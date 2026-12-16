# fix-ledger-2: plan

Protected surfaces touched: the ledger's seal (verification) and the SQLite schema in
`block-engine`. One Codex review of the built diff (owner's rule of 2026-12-10).

## #155: a cut at the tail

- `runs_head`: one row (`seq`, `run_id`, `hash`) naming the ledger's last row, in the same
  database. `append_run` advances it in the same immediate transaction as the insert, and
  only when it still names the tail it read (or the ledger is empty and has no head), so a
  cut followed by appends keeps its evidence.
- Schema step 3 (one SQL step) seeds the head from the tail of an existing ledger.
  `SCHEMA_VERSION` rises to 3, so a build that does not keep the head refuses the file
  rather than appending past it.
- `verify_ledger` reads the rows and the head in one read transaction. After the chain
  walks intact, the head must name the last row present (seq, id, hash). If not, a new
  result `end_mismatch` states what the ledger recorded as its end and what is last now,
  without assigning a cause; `checked` is the count of rows that verified (all present).
  An empty ledger with no head is intact; a non-empty one with no head is `end_mismatch`.
- Readers moved together: `seal.ts` (Settings and Ledger), `useLedger.ts`, strings,
  `api.ts`, the MCP answer and tool description, ARCHITECTURE.md and the doc comments that
  said a tail cut is not detected.
- Limits stated: anything that can write the file can rewrite the head too; a restored
  copy of the whole file carries its own head.

## #195 and #304: words this build cannot read

- `Gate::Unreadable`, `Outcome::Unreadable` and `Actor::Unreadable` (serialised
  `unreadable`). `run_from_row` decodes an unknown gate, outcome or actor kind into these
  instead of `Observed`, `Unobserved` or `External`. No stored word is carried (nothing to
  escape, nothing that can read as a known label).
- `refused_cause` refuses to append any of them.
- `verify` reports a new result `unreadable` (field named) for such a row, after the
  sequence and link checks and before the separator and seal checks: the seal cannot be
  recomputed over a word the build cannot read, so neither intact nor broken is true.
- Readers: labels in `GATE_LABEL` / `OUTCOME_LABEL`, the actor label, `seal.ts`,
  `useLedger.ts`, MCP.

## #303: a managed agent's commands

- Narrowed after review round 1 (findings 3 to 6): only a command Tervin Rules allowed and
  Tervin started itself (an ACP terminal) is recorded, as the Thread's agent with
  `enforced_allow`, when its own waiter sees it end. `CommandStarted.allowed` carries that
  from the one place it is true (`acp::normalize::command_started`).
- Every other agent Block (Claude, Codex, Muse, transcripts) is the host's report: it can
  be a refused proposal, a replay of a resumed transcript, or paired with the wrong
  result, so it writes no Run until the host's call id reaches the Block.
