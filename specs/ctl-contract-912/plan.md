# ctl-contract-912: a version for the contract, and one verb that runs and waits

Issues #912 and #913. Protected surface: the external control socket and the MCP server in
`tervin-app`. No new server verb, no new way into a pane, no schema change.

## #912, the contract version

- `ctl::discovery::CONTRACT`, a whole number starting at 1, is the one constant. `capabilities`
  serves it as `contract`; `tervin mcp` serves the same number as `tervin/contract` in `_meta`, on
  the legacy handshake and on every modern result, because `_meta` is where the protocol lets a
  server add a field.
- `tests/fixtures/contract-1.json` records, for each documented answer, every field and the JSON
  types it takes. `tests/external_control.rs` asks for the answers over the real socket and
  `tests/mcp_wire.rs` over real stdio, and both compare them with the record whose number is
  `CONTRACT`. A field lost or retyped fails and says to move the number; a new field fails and says
  to add it to the record, so a field added today is held tomorrow.
- Out of the record: `contribute` and `read-form`, already documented as unstable.
- The guide says what is a breaking change and carries the exit codes, held to `cli::EXITS`.
- Not built: serving an older version beside this one.

What the test cannot do: stop a person who edits the record of the current number in place. The
file's name carries the number, and the failure says not to edit it.

## #913, `run-command`

`tervin ctl run-command --pane <id> [--timeout <s>] "<command>"`.

**Composed in the client**: the CLI sends the same `send-text` request `send-text --submit` sends,
then the same `wait-block` request. The server is not touched, so the decision, the audit rows, the
actor, the approval path and the one place a Return is appended are the existing ones by
construction. A server verb would have needed a second caller of `send_text` and would have held a
blocking thread across a submit and a wait. The cost is that a program speaking the socket itself
sends the two requests; `capabilities` says so beside the verb.

| What happened | Printed | Exit |
| --- | --- | --- |
| Ended | `submitted: true`, `block_id`, `finished: true`, `status`, `exit_code` | 0 |
| Ended, no status reported | the same, `status: "unknown"`, `exit_code: null` | 0 |
| Still running at the deadline | `finished: false`, `timed_out_after_s` | 0 |
| Submitted, no Block seen | `send-text`'s own answer: `block_id: null` and why | 0 |
| Needs an approval | `send-text`'s own answer: `held: true`, `submitted: false`, `request_id` | 0 |
| Denied, or refused before the rules | nothing; the reason on stderr | 1 |
| Submitted, then the wait failed | `submitted: true` and `block_id`; the reason on stderr | 1 |
| The submit was never answered | `ok: false`, `submitted: null`; the reason on stderr | 1 |
| Nothing serving when asked | nothing; the reason on stderr | 3 |

**The command's status is only ever `exit_code` in the answer.** ctl's own codes 0 to 3 keep their
meaning: a command that exits 3 would otherwise read as "Tervin is not running", and one that exits
1 as "refused, and has not run". So 0 means Tervin answered, not that the command succeeded, and the
documents say it in those words.

A wait that fails after the submit exits 1 and never 3, and still prints the Block: a caller that
read "not running" would send the command a second time.

No answer carries what the command printed (spec 040 T032): `wait-block` has no such field.

Typed as a command line, `tervin ctl run-command` asks under FR-037 as `send-text` does. That needs
no rule change: only the read verbs are excepted.

## Third commit

The zsh tests in `tests/blocks_end_to_end.rs` set `DISABLE_AUTO_UPDATE=true` in the shells they
start. Test support only.
