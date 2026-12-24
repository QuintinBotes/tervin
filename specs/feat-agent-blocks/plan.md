# Plan: an agent can follow the Block its command started (#552, #553, #554)

Protected surfaces touched: the external control surface in `tervin-app` (`ctl.rs`, a reply
shape and two new verbs), what `read-block` serves (spec 040 T032, decided 2026-12-10:
withhold output), and the rules engine's `CTL_READS` (two verbs rated as reads).

## What is missing

Blocks reach the database only when they finish (`commands::handle_block_events`), so a
running Block exists only as a `block://started` event to the window. `send-text --submit`
replies `{"ok":true,"submitted":true}` and an agent cannot learn which Block its command became,
whether it is still running, or how it ended.

## Design

1. **`block_watch::BlockWatch`**, in `AppState` and handed to `CtlDeps`: an in-memory, bounded
   (256) record of Blocks seen starting and finishing, fed by `handle_block_events`
   (`Started`, `Finished`). It keeps each Block with its output and parsed output cleared, so
   nothing it holds can leak output. A `parking_lot::Condvar` wakes waiters. Eviction drops the
   oldest finished Block first, so a long-running Block outlives the churn of other panes.
2. **#552** After an allowed submit is written, `send_text` waits up to 2 s for a Block that
   started in that pane at or after the dispatch stamp, with the same command (trimmed), and
   that no earlier submit was handed. The reply carries `block_id`, or `block_id: null` with a
   sentence saying none was seen (no shell integration, or the shell had not reached a prompt).
   The match rules are `origin::Origin::fits`'s minus the cwd, and the stated limit is the same:
   a person typing the byte-identical line into that gap.
   `read-block` serves a running Block from the watch, and every Block field by field through
   `disclosure::block_row`: the command, where and when, status, exit code, git facts, output
   size and truncation, parse counts. Output (`inline`, `spill_path`), parsed paths, URLs and
   diagnostics, the note and tags are not served; `output.withheld` names `command_output`.
3. **#553** `wait-block <id> [--timeout <s>]` (default 60, at most 600): answers at once for a
   finished Block (database or watch); for a running one waits on the condvar; replies
   `finished: true` with status and exit code, or `finished: false` saying it timed out. An id
   neither knows is refused by name. The CLI's read timeout is the wait plus its usual 10 s.
4. **#554** `list-blocks --pane <id>`: the newest 50 Blocks of a pane, running ones from the
   watch and finished ones from `query_blocks`, as `{id, command, status, exit_code,
   started_at}`; never `preview` or any output. A pane neither the window nor the database
   knows is refused by name.

Both new verbs are reads: no pane, window or shell is reached, so like the other reads they are
not put to Tervin Rules per request and leave no audit row (`ctl.rs`, "the read surface");
they exist only while external control is on (no socket otherwise); and they are added to
`CTL_READS`, so an agent's `tervin ctl wait-block ...` typed in a pane is rated Low like
`read-block`, and anything else on the line still asks.

## Tests

`block_watch.rs` unit tests; `external_control.rs` over the real socket with a real `/bin/sh`
(a Block start is reported to the watch as `handle_block_events` would, since `/bin/sh` has no
shell integration); `man_and_completions.rs` probes; `classify.rs` lists.
