# 028 stage 5: every test line says who saw it (US2)

Written 2026-11-08. Builds spec 028 US2 (FR-003, SC-003; tasks T014-T025) on stages 1 to 4. It adds a
field to `command.completed` in the shared event vocabulary, so per CLAUDE.md it takes this plan and
an adversarial Codex review before code. Revision 3: the first two revisions added a `blocks` column
and were refused twice (the history is at the end); this one changes no SQLite schema and no IPC
command.

## The problem, in the tree as it stands

A packet's `## Tests` is `Vec<String>` built only from `test.completed` events
(`agent-runtime/src/handoff.rs:518`), and only the Claude normaliser emits one
(`claude/normalize.rs:1195`), from the relayed tool result. So a test run Tervin hosted for an ACP
agent (`acp/mod.rs:2170-2213`: `child.wait()` on a process Tervin spawned) is absent from the packet,
a Codex run is absent too, and a Claude line reads exactly like an observation though Tervin saw no
process exit. ACP and Codex both write `exit_code_reported: true`, so nothing distinguishes them.

Two more defects on the same path:

- `acp/mod.rs:2207` passes `info.code.unwrap_or(-1)` with `exit_code_reported: true` for a process
  Tervin killed, one ended by a signal and one whose `wait()` failed, and the summary prints
  "exit -1" for the last two.
- Pairing is by position, in both readers. `AgentBlocks` keeps one open Block per Thread and gives
  every output and completion to it (`agent_blocks.rs:85-151`); the packet builder does the same with
  its `open` slot (`handoff.rs:463-512`). ACP terminals run concurrently, so terminal A's output and
  exit land on terminal B's Block and B's packet line.

## The design: identity at the source, and the packet reads only the events it was built from

1. **The ACP terminal names its execution.** `create_terminal` makes one `BlockId` per terminal and
   passes it to `command_started` and `command_finished`, so that terminal's `command.started`,
   `command.output` and `command.completed` all carry `block_id: Some(id)`. No other adapter sets
   it. The field already exists on all three events and nothing reads it today.
2. **`command.completed` gains `#[serde(default)] exit_observed: bool`**: true only when Tervin waited
   on the process and read its status. Set only by `command_finished`, and only when the process
   returned a code and Tervin did not kill it; in that same case `exit_code_reported` is true, and
   otherwise both are false. An older event reads `false`. Every other construction writes `false`;
   the field is a compile error where missing, so this is one commit. The summary says "exit N" only
   for a code read from the process, "terminated by Tervin" when killed, and "ended with no exit
   status" otherwise.
3. **The ACP terminal reports its tests from the whole output.** The excerpt on `command.output` is
   the first 4,000 characters (`acp/normalize.rs:650`), and a test runner's summary is at the end.
   `command_finished` runs `block_engine::parse::extract` over the full text it already holds and,
   when it finds a summary, emits `test.completed { block_id: Some(id) }` after the completion. This
   is what the Claude normaliser does from the full stdout (`claude/normalize.rs:1180`).
4. **`AgentBlocks` pairs by id when there is one.** A `command.started` carrying `block_id` opens a
   Block with that id, keyed by the id rather than the Thread, so it neither closes nor is closed by
   another command; its output and completion go to it by id; a Thread ending closes every Block it
   has open. Events without an id keep today's one-per-Thread behaviour. So the Block a packet names
   is the Block of that execution, with its output and its exit.
5. **The packet's pairing does the same.** In `from_events`, a `command.started` with an id records
   its index by id; output and completion with that id go to that record. Without an id, today's
   positional pairing.
6. **Test lines are built from the page of events alone.** No Block is read, so nothing outside the
   snapshot can enter: the admission problems of revisions 1 and 2 have no surface. `TestLine
   { suite, passed, failed, skipped, exit_code: Option<i32>, by: Observer }`, `Observer = Tervin
   { block_id } | Runtime { name }` (serde `tag = "kind"`, snake_case; `Foreign` is US4's).
   - A `test.completed` with `block_id: Some(b)`: `Tervin { b }` exactly when the
     `command.completed` with that id is in the page with `exit_observed: true`, and its `exit_code`
     is the line's; otherwise `Runtime`. A pointer alone is never an observation (scenario 4).
   - A `test.completed` with no id: `Runtime { name }`, no exit code (Claude; scenario 1). It claims
     the command completed immediately before it in the stream, which is how the Claude normaliser
     emits the pair (`claude/normalize.rs:1166-1205`, one tool result, three events in order).
   - A completed command no `test.completed` claimed, whose output parses to a test summary:
     `Runtime { name }` with `exit_code` when `exit_code_reported` (Codex, scenario 5, and ACP
     threads recorded before this change, which read as reported rather than observed: weaker than
     the truth, never stronger).
   - `name` is the agent's display name, through `one_line_name`.
   - Rendering per data-model.md: "exit C observed by Tervin in Block <id>"; "exit C as reported by
     <name>"; "as reported by <name>, which gave no exit status". When any line is not `Tervin`, one
     sentence after the list: "Reported lines are the agent's own account of its tool output;
     Tervin did not see the process exit." Items escaped as now. No line: no `## Tests`, and
     `## Not included` gains the sentence of the review's answer 4. The cap keeps failures
     first, as now; tests are never cut by `fit` and never lifted on read-back.
   - A count in an agent's message is never a line (scenario 3): no message text is parsed.
7. **Names from the registry.** Stored events carry the runtime id as the display name
   (`store.rs:2963`), so a packet from the store said "claude-code", in `origin` too.
   `prepare_handoff` takes `runtime_display_names` (`commands.rs:2289`) and re-resolves each event's
   `agent.display_name` before building, falling back to the id.
8. **UI**: `api.ts` `ContextBundle.tests: TestLine[]` and `Observer`; the handoff window's record
   strip gains one line, "tests: N observed by Tervin, M reported", from the bundle. `ContextBundle`
   is not stored anywhere, so the wire change has no reader of the old shape.

## Revision 3's review (Codex: NO-GO, four P2) and the answers

Codex found no route for an agent to reach the `BlockId` or `exit_observed`, and closed both P1s.
These answers amend items 1 to 6 above.

1. **A Block's life is its execution's.** (a) A keyed Block is not closed when the turn or the
   Thread completes (`acp/mod.rs:1209` reports the turn's end while terminals can still run); it
   closes on its own completion, which the waiter always emits. Only `Disconnected` and `Failed`
   close keyed Blocks, as `Unknown`, and each is kept in a bounded list of ended-early Blocks
   (`MAX_ENDED_EARLY = 32`, with its reason) so that a late completion with its id still finishes it
   with its real exit and output, by the same id. (b) `command.started` is emitted before the waiter
   and the readers are spawned, so no completion can precede its start
   (`acp/mod.rs:2171` versus `:2233`).
2. **Drained, whole output or no count.** The waiter keeps the readers' join handles and, after the
   exit, awaits both with a bound (`READER_DRAIN = 2s`, with its reason: a grandchild holding the
   pipe open must not hold the completion). It emits `test.completed` only when both readers reached
   EOF and the buffer was not truncated (`TerminalOutput.truncated`, the agent's own limit or 1 MiB):
   a summary parsed from partial output would put understated counts beside "observed by Tervin".
   Otherwise no test event, and the packet's fallback (item 3) applies with `Runtime`, never
   `Tervin`.
3. **Counts from all of a command's output, not its first excerpt.** `from_events` keeps, beside the
   rendered excerpt (unchanged), every output chunk of each command, up to `MAX_COUNTED_OUTPUT`
   (1 MiB, the terminal default, with its reason), and the fallback parses that at completion. Over
   the bound, no line is drawn from it and `## Not included` names the command whose output was too
   long to count tests from. This is what recovers a Codex summary delivered in later deltas.
4. **The absence sentence says what was read.** "no test run in the recorded events this packet was
   built from", which stays true when the page is cut; the existing omission already says how many
   events lay beyond it.

Tests added for these, through the real emitters: `a_turn_that_ends_before_its_terminal_leaves_the_block_to_its_own_exit`,
`a_late_exit_finishes_a_block_that_ended_early`, `a_fast_exit_never_precedes_its_start` (a real
`/bin/sh -c true` through the ACP terminal path), `output_still_arriving_after_exit_is_waited_for`,
`a_truncated_run_is_never_counted_as_observed`, `a_summary_in_a_later_chunk_is_counted`,
`output_too_long_to_count_is_said_and_not_counted`.

## Revision 4's review (Codex: NO-GO; drained output closed) and revision 5

Codex closed the drained-output answer and found no route promoting a reported count to "observed by
Tervin". It refused three things, and revision 5 answers each by removing machinery rather than adding
it. Where this section disagrees with anything above, this section is the design.

1. **No reconstruction of a runtime's output.** Codex emits `outputDelta` chunks and, at completion,
   the `aggregated_output`, each trimmed and clamped to 16 KiB (`codex/normalize.rs:309`, `:556`,
   `:906`); concatenating them double-counts, and the clamp loses what a summary needs. So the packet
   never parses output. **Every test line comes from a `test.completed` event**, and each adapter
   emits one from the whole text it holds, as the Claude normaliser already does from the full stdout
   (`claude/normalize.rs:1180`): the Codex normaliser from the unclamped `aggregated_output` at the
   command's completion, right after its `command.completed`; the ACP terminal from its drained,
   untruncated buffer (answer 2 of revision 3). Each is emitted only when
   `block_engine::parse::extract` finds a summary. `MAX_COUNTED_OUTPUT`, the per-command output
   buffer and the "too long to count" line are gone. A Codex line's exit is its completion's
   reported code, through the same pairing a Claude line uses (the completion immediately before it,
   id-less). Codex Threads recorded before this change have no `test.completed` and so no test line,
   which is what every packet says of them today.
2. **No ended-early cache.** A keyed Block closes on its own completion; a turn or a Thread
   completing does not close it. `Disconnected` and `Failed` still close it as `Unknown` (the
   completion may never reach this process), and a keyed completion that arrives after that, for an
   id with no open Block, repairs the stored Block: `AgentBlocks` returns it as a late finish, and
   `apply` reads the Block by id from the Store, sets its exit, status and end, and writes it back.
   The Store is the record, so there is no bound to fall off. Output that arrived after the close is
   not added; the Block is already marked truncated.
3. **The absence sentence names what is absent.** "no test result in the recorded events this packet
   was built from": a test result is a `test.completed`, the only thing lines are built from, so the
   sentence is true of a run whose summary could not be read and of a page cut short.

Tests replacing those of revision 3 that this removes: `a_codex_run_reports_its_tests_from_the_whole_output`
(`codex/normalize.rs`: a summary past 16 KiB of aggregated output, and deltas before it, yield one
`test.completed` with the true counts); `a_late_exit_repairs_the_stored_block` (`agent_blocks.rs`
with a real Store); `a_turn_end_leaves_a_running_terminal_block_open`.

## Revision 5's review (Codex: NO-GO, four P2) and revision 6

Codex closed the cache, the reconstruction and the absence sentence, and again found no route to
"observed by Tervin" without `exit_observed` on a completion with the same Block id. Its four P2 are
answered below. Where this section disagrees with anything above, this section is the design.

1. **A Codex aggregate can be partial before Tervin sees it.** Codex caps the transcript it retains
   (`unified_exec`), and exec forwards that aggregate; a multi-target `cargo test` can lose middle
   summaries and be undercounted, and nothing in the wire format says so. Tervin cannot detect it,
   so it does not claim completeness: the reported sentence becomes "Reported lines are the agent's
   own account of its tool output and may be partial; Tervin did not see the process exit." This is
   a known limit of a `Runtime` line, recorded in `specs/028-handoff-packet/redesign.md`. It cannot
   affect a `Tervin` line, whose counts come from the buffer Tervin drained itself.
2. **Exec can interleave one turn's events with the next.** The stdout task emits a line's events
   one at a time after releasing the normaliser lock (`codex/runtime.rs:712`), and `running` is
   cleared without joining it (`:783`), so a resumed turn's reader can put completion B between
   completion A and A's test result. Two changes, each sufficient for the case the other misses:
   - At the source: the stdout task emits a line's whole batch while still holding the state lock.
     `emit` is an `UnboundedSender::send`, synchronous and non-blocking, and takes no other lock, so
     the batch is contiguous on the channel and the lock is held no longer than a few sends. The
     Codex normaliser emits a completion and its `test.completed` from one `item.completed` line, so
     the pair cannot be split.
   - In the packet: an id-less `test.completed` claims `last_completed` only when that completion's
     command equals the result's `suite` (both normalisers set `suite` to the command:
     `claude/normalize.rs:909`, `:1197`; `codex/normalize.rs:637`). Otherwise the line carries no
     exit code and reads "as reported by <agent>, which gave no exit status". This also covers any
     adapter that someday reorders without a lock to fix.
   Test: `a_test_result_after_another_commands_completion_takes_no_exit` (`handoff.rs`).
3. **The repair must not overwrite a user's edit.** Revision 5 read the Block and wrote it back
   through `upsert_block`, which sets tags, note and bookmark from the copy it read
   (`store.rs:747`). The repair is instead a new field-limited method,
   `Store::finish_block(id, exit_code: Option<i32>, status, ended_at, duration_ms) -> Result<bool>`:
   one `UPDATE blocks SET exit_code, status, ended_at, duration_ms WHERE id = ?1 AND status =
   'unknown'`, returning whether a row changed. It touches no column a user edits and no FTS column,
   needs no schema change, and its `WHERE` makes a second late completion, or one for a Block that
   was never closed early, a no-op. Test: `a_late_exit_keeps_the_note_tags_and_bookmark`
   (`block-engine`, real SQLite).
4. **A missing status is not a failure.** `agent_blocks.rs:143` infers `Succeeded`, `Interrupted` or
   `Failed` from an unreported code. That inference stays for id-less completions, whose runtimes
   send a success flag the code was derived from. A keyed completion (a terminal Tervin hosts) has
   no such flag: when it is not reported, its Block is `Unknown` with no exit code, both on the
   ordinary path and through `finish_block`. Test:
   `a_terminal_that_gave_no_status_is_unknown_not_failed` (`agent_blocks.rs`).

## Revision 6's review (Codex: NO-GO, one P2) and revision 7

Codex closed all four of revision 5's findings at design level and found no route to "observed by
Tervin" without a reported, observed completion with the same Block id. One new P2 and one
correction, both in the packet:

1. **A keyed completion with no status is not a failure in the packet either.** `from_events` keeps
   `Some(-1)` marked derived (`handoff.rs:536`) and "Commands run" renders that as "the runtime said
   it failed" (`:979`), so a terminal Tervin killed, or one whose wait failed, is described with an
   outcome nobody gave. A completion carrying a `block_id` whose `exit_code_reported` is false
   records `exit_code: None`, with or without a start seen, and its command is listed with no
   status. Id-less completions keep the derived wording, because their runtimes did say succeeded
   or failed. Test: `a_terminal_tervin_killed_is_listed_with_no_outcome`.
2. **The suite is compared with the completion's own command**, carried beside `last_completed`,
   not with the record the completion was filed under: with overlapping commands that record can
   belong to another start (`handoff.rs:531`).

## Tests (each a claim)

- `tervin-core`: `an_older_completion_reads_as_not_observed`.
- `acp/normalize.rs`: `a_command_tervin_waited_on_is_marked_observed_and_names_its_block`;
  `a_terminated_command_is_neither_reported_nor_observed`;
  `a_command_with_no_status_is_not_summarised_as_exit_minus_one`;
  `a_test_summary_past_the_excerpt_is_still_reported`.
- `agent_blocks.rs`: `overlapping_terminals_each_keep_their_own_output_and_exit`;
  `a_completion_for_another_execution_never_closes_this_block`; the existing id-less tests unchanged.
- `handoff.rs`: `a_test_line_names_who_observed_it_and_a_relayed_count_is_reported`;
  `a_pointer_to_a_block_is_not_an_observation_of_its_exit`;
  `a_runtime_reported_exit_is_reported_even_with_parsed_tests`;
  `a_claude_run_is_one_line_not_two`; `a_count_written_in_prose_is_not_a_test_line`;
  `overlapping_executions_keep_their_own_lines`; `no_test_run_is_said_as_not_included`; and
  `tests_and_diagnostics_are_carried_because_they_are_usually_the_point` rewritten for `TestLine`.
- `tervin-app/tests`: `a_test_run_tervin_hosted_is_observed_by_tervin_in_its_block`: a Python ACP
  agent over a real pipe asks Tervin to run a command printing a test summary past 4,000 characters;
  the events go through `AgentBlocks::observe`, `upsert_block` and `append_event` on a real Store;
  `prepare_handoff` renders "observed by Tervin in Block <id>" and that Block exists with that exit.
  Returns early without `python3`. `a_stored_claude_thread_is_named_claude_code_in_its_packet`.
- UI: the observers line in `handoffmodal.dom.test.tsx`.

## Risks

- "Observed by Tervin" is the strongest claim a packet makes. It rests on one adapter path setting
  `exit_observed` and a `block_id` it generated; the review should look for any other path that can
  produce a `command.completed` with `exit_observed: true`, and for any way an agent's own output can
  forge one (an ACP agent sends JSON-RPC; it cannot write a Tervin event directly).
- If a Block fails to persist (`agent_blocks::apply` logs and continues), the line still names its id.
  The observation is true; the reference is then to a Block the store does not hold.

## History

- **Revision 1, Codex: NO-GO**, two P1 (an exit certifying the wrong command; a start-time cutoff
  admitting completions after the read), three P2 (Claude's event and Block counts differ; a Block cap
  hiding a run then saying none was recorded; "exit -1" left in the summary), one P3 (stored display
  names). It confirmed the `blocks` column itself was schema-sound.
- **Revision 2, Codex: NO-GO.** Closed the cap, the summary and the names; not the other two: command
  text cannot identify an execution (A closed Unknown, B finishes, C with A's text starts, A's late
  completion certifies C), and completion counting cannot identify one either (an ACP `tool_call`
  completion with no start leaves a surplus that admits a later Block). New P2: old Codex Blocks with
  no witness disappeared, against scenario 5.
- **Revision 3** answers both with identity rather than text, reads no Blocks, and drops the schema
  change. Codex: NO-GO, four P2 (Block lifetime; undrained output; streamed Codex output; the absence
  sentence), answered in revision 4.
- **Revision 4**, Codex: NO-GO. Drained output closed; the ended-early cache had a bound to fall off,
  Codex's streamed output cannot be rebuilt from its clamped chunks, and the absence sentence still
  confused missing counts with missing runs. Revision 5 answers by removing the cache and the output
  reconstruction.
- **Revision 5**, Codex: NO-GO. Closed: the cache's bound, the output reconstruction, the absence
  sentence; no route to "observed by Tervin" without `exit_observed` on a completion with the same
  Block id. Four new P2, open: Codex's aggregate can already be capped upstream; the exec transport
  can reorder a completion and its test result across turns (`codex/runtime.rs:712`, `:783`); the
  Store repair can erase a tag, note or bookmark edited between its read and its write
  (`store.rs:807`, `:747`); and an unreported `-1` still becomes `Failed` (`agent_blocks.rs:143`).
  Proposed answers are in `2026-11-08-028-stage5-handover.md`.
- **Revision 6** answers the four: the partial aggregate is stated in the reported sentence and
  recorded as a known limit; exec emits a line's batch under one lock and the packet pairs an
  id-less result only with a completion of the same command; the repair is a field-limited
  `Store::finish_block` guarded on `status = 'unknown'`; a keyed completion with no status is
  `Unknown`, never inferred.
- **Revision 6**, Codex: NO-GO, closing all four of revision 5's findings. One new P2: the packet
  still renders a keyed unreported `-1` as "the runtime said it failed". Revision 7 lists it with no
  outcome, and compares a result's suite with its completion's own command.
- **Revision 7**, Codex: NO-GO, closing revision 6's P2 and confirming the implemented ACP, Codex
  and packet parts against the plan. One new P2: keyed output whose start the page does not hold fell
  back to positional pairing and could join another command. Fixed in the build: keyed output
  belongs to its id or to a record of its own, which its completion then names
  (`keyed_output_whose_start_was_not_kept_never_joins_another_command`).
- **Commit review (Claude, Muse's quota exhausted)**: NO-GO, three P2 and a P3, fixed in the
  follow-up commit. The design change: revision 5's "Disconnected and Failed close a keyed Block"
  and its Store repair are withdrawn. ACP cannot tell a cancelled turn from a crash, and nothing needs
  to close a keyed Block early, because its own completion always comes from Tervin's waiter. The
  ledger in `specs/028-handoff-packet/redesign.md` has the rest.
