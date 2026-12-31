# tools-828: the lines of #828 that waited on the owner's other tools

Protected surfaces: the approval request (`rules-engine/src/policy.rs`), one table in
`block-engine`'s SQLite file, one IPC command in `tervin-app`. Nothing here decides anything: no
allow, deny, gate, seal or audit row changes.

## 026 T013: publish-guard's sentence on the approval

`Guard::check` answers `Err(Refusal)` where it refuses and `Ok(Some(sentence))` where the plugin
exited 0 with a `systemMessage`. `ApprovalRequest` gains `scan_notice: Option<String>`, set by the
arbiter and by `evaluate_action_on` before the request is held, as `holds_until` is. The card and
the sheet draw it as one `Partial` row with the plugin's own sentence. Silence draws nothing: it
does not tell a clean scan from an owner the plugin does not protect.

A finding is a refusal before any sheet opens (FR-002), so no approval ever carries one and no row
for it is drawn. The refusal's first line stays where it is today: the audit row and the agent's
denial.

## 022 T025: a circuit-breaker session under a Run

- When a command starts on this machine and a session file is at or above its directory, Tervin
  asks `cb` for the session's `id` off the caller's thread. Not through the reading `phases` keeps,
  which could be from before the command (review round 1). At most four at once, two seconds each.
- When that command's Run is sealed, the id is kept for it only if the reading was back at or
  before the Run's end. A quicker command, a Run with no Block, a null or missing id: nothing kept.
- Kept in a new table, `run_breaker_sessions (run_id, session_id)`, outside the seal. A new table
  needs no schema step (`UPGRADES`' own comment) and an older build does not look at it.
- `circuit_breaker_run_log(run_id)` runs `cb status --json` in the sealed Run's own `cwd`, only where
  an id was kept, and answers the log only where the id printed now is that one. The window sends no
  path.
- Runs draws the entries under "circuit-breaker session", each "recorded by circuit-breaker", after
  a sentence that the session was open during the Run and its entries need not be the Run's.

## 021 T016, T017, T041

Unknot reads `TERVIN_AGENT` on its main branch (its pull request 658), in no release yet. T017 is a
test on a real pty in a throwaway repository, always with the marker set; an Unknot that takes the
marker for a person refuses the one-letter rationale and accepts nothing, and the test returns early
there. `docs/AGENTS.md` says marker, not boundary, and that it needs an Unknot with that change.
