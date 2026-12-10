# 028 redesign, answering the review (for adversarial review before T005-T013)

Written 2026-11-07. The review of the plan (`research.md`, "Review (2026-11-05 ...)") found the MVP
unsafe as planned. Three of its findings were defects in shipped code and are fixed in `f595b26`. This
file answers the rest. Nothing here is built.

## 1. Where a packet came from is Tervin's record, never the webview's

- `thread_handoff` builds the packet and keeps a **preparation snapshot** in `AppState`:
  `{snapshot_id, from_thread, built_at, bytes, sha256}`, keyed by a random id, bounded to the last
  `MAX_SNAPSHOTS` (8) and dropped when the source Thread is removed. The response carries
  `snapshot_id` and the bytes for the modal to show; it carries no hash the webview is asked to echo.
- Sending is one new command, `thread_handoff_send {snapshot_id, text, target}`, where `target` is a
  profile to start or a running Thread to reply to. The host looks the snapshot up, computes
  `edited = sha256(text) != snapshot.sha256` itself, and writes `handoff.sent {from_thread, to_thread,
  snapshot_sha256, sent_sha256, edited}` from its own values. An unknown or expired `snapshot_id` is
  refused with a sentence and nothing is sent. The webview cannot name `from_thread`, a hash or
  `edited`.
- The `## Packet` line is written by `to_prompt` and is **not** evidence on read-back: a receiving
  Thread's "carried unedited" receipt comes only from its own stream holding a `handoff.sent` whose
  `to_thread` is this Thread and whose `sent_sha256` equals the sha256 of the `user.prompted` text it
  absorbed. A pasted or forged `## Packet` line yields no receipt sentence.

## 2. What the modal showed is exactly what is sent

- `thread_handoff_send` passes `text` to the adapter as the prompt verbatim: no trimming, no `@path`
  expansion, no staged attachments (`attachments` is always empty on this path), so it does not go
  through the composer's send at all.
- Test, against a real pipe: the fake ACP agent records the prompt bytes it received;
  `the_bytes_the_agent_received_are_the_bytes_the_modal_sent` asserts equality for a start and for a
  reply, with a `@path` and a leading space in the text that the composer would have changed.

## 3. A refusal read from a packet is that packet's claim

- `absorb_briefing` keeps lifting `## Refused actions`, but each lifted refusal is marked
  `carried: true` with `carried_from` set, and `to_prompt` renders carried refusals under their own
  line, "The earlier packet listed these; Tervin did not see them happen", unless the receipt in 1
  verified that packet unedited, in which case they read as the earlier hop's record.
- Refusals are never cut by `fit`. The `MAX_ITEMS` bound on refusals in `from_events` stays, and stays
  named in `## Not included`, because it is the oldest refusals of a long chain.

## 4. Every loss is named

- `fit` owns every truncation: the 2,000-character last message, excerpt line limits, plan steps
  beyond a bound and problems beyond `MAX_ITEMS` are cuts in the same ordered list as the six the plan
  names, each named in `## Not included` and in `cut`. Nothing truncates outside `fit`.
- `carried_briefing` is never cut, because an edited earlier briefing cannot be taken apart and may
  hold refusals; when it alone keeps a packet over the ceiling, `over_ceiling_by` says so and names it.
- The modal recomputes the estimate from the edited text, and the host recomputes it again from the
  bytes it sends; the response a send returns carries the host's figure.

## 5. Compatibility

- Fixtures captured from `to_prompt` at `f595b26` (v1 prose, and the `ContextBundle` JSON a v1 build
  stored) are committed under `crates/agent-runtime/tests/fixtures/handoff-v1/` and read back by tests.
- A `## Packet` naming a version Tervin does not read is treated as v1 with an omission line saying the
  version was not recognised; nothing in it is lifted beyond what v1 lifts.
- The later `Vec<String>` to `Vec<TestLine>` change reads old JSON through `#[serde(untagged)]` with a
  test on the captured fixture.

## Changes to the IPC surface, for this review

New command `thread_handoff_send`; `thread_handoff`'s response gains `snapshot_id`, `cut`,
`tokens_estimate` and `over_ceiling_by`; nothing is removed. `ipc.registered.test.ts` gains the new
command's caller in the same commit.

## Review of this redesign (2026-11-07, adversarial, Codex): no-go, and revision 2

Closed by the design above: exact-byte sending with no attachments or `@path` expansion (the modal's
explicit Send or Launch press, with the full text and destination shown, is the consent the composer
gave); captured v1 fixtures with an unknown-version fallback. Still open, and answered here:

**R2.1 The receipt is an event the host writes on the receiving Thread, not a predicate over text.**
`thread_handoff_send` writes, on the Thread it starts or replies to and at the moment it sends,
`handoff.received {snapshot_id_hash, edited}`, where `edited` is the host's comparison of the sent
bytes with the snapshot's. Read-back gives the "carried unedited" receipt only from that event on the
Thread's own stream, never from `## Packet` or a hash in the text. Only the host writes Thread events
(adapters' normalised events and the host's own); if any webview route can append one, that is a
defect this change must close, and the review should name it.

**R2.2 Snapshots are unguessable, single-use and die with their Thread.** A snapshot id is 128 random
bits. `thread_handoff_send` takes the snapshot out of the store, so one preparation is one send; a
second send needs a second preparation. Insertion and removal share one lock with Thread removal:
preparing for a Thread already removed inserts nothing, and removing a Thread removes its snapshots in
the same critical section.

**R2.3 Each refusal keeps its provenance across hops, and forwarding never promotes it.** A refusal is
`observed` (Tervin's own `permission.denied` in this Thread) or `claimed` (lifted from a packet), and a
claimed refusal stays claimed on every later hop whatever the receipt says, rendered under "earlier
packets listed these; Tervin did not see them happen", with the "ask before retrying" sentence kept for
both. The `MAX_ITEMS` bound on refusals remains, keeps the newest, and is named; the documents stop
saying refusals are never cut and say refusals are never cut to fit the ceiling.

**R2.4 The carried briefing is bounded by a refusal, not by silent loss.** `absorb_briefing` carries a
nested carried briefing forward rather than dropping it on a well-formed hop. The whole carried text is
capped at `MAX_CARRIED_BRIEFING` (8,000 characters); a packet whose carried history is over that is not
built: `thread_handoff` answers "The earlier handoffs carried here are N characters, more than a packet
holds. Nothing was sent; start the next agent from the task, or attach the earlier packet as a file."
Nothing is deleted to make it fit.

Checked for R2.1, 2026-11-07: events reach the store from two places only. The adapters' normalisers
map their runtime's output onto fixed `EventPayload` variants, and pane-agent observation
(`pane_agents.rs`, fed by OSC markers any program in a pane can print) emits exactly `thread.started`,
`user.prompted`, `agent.message`, `tool.requested`, `tool.completed`, `file.changed` and
`runtime.unclassified`. Neither can produce `handoff.received`, so only the host writes it. A pane
program can fake a `user.prompted` carrying a packet; R2.3 makes everything lifted from it a claim.

## Re-review of revision 2 (2026-11-07, adversarial, Codex): two closed, two open; revision 3

Closed at the design level: refusal provenance (R2.3) and loss and growth (R2.4). The event-source
check holds, with one correction: transcripts also produce `command.started`, `command.output` and
`command.completed`; none of the sources can produce `handoff.received`.

**R3.1 A receipt names the prompt it belongs to, and says "handed over", not "received".**
`handoff.received {prompt_sha256, edited, snapshot_built_at}` is written on the receiving Thread
only after the adapter accepted the prompt, where `prompt_sha256` is the sha256 of the exact bytes
handed to it; a dispatch that fails writes no receipt, so no receipt exists for a prompt that never
went. Association is by hash, so the receipt landing after the adapter's own `user.prompted` is
expected and harmless. Read-back associates a receipt with a `user.prompted` only when that prompt's
text hashes to `prompt_sha256`; several packets in one Thread each find their own, and a prompt with no
matching receipt has none. The sentence it yields is about where the text came from ("a packet Tervin
built and handed over unedited"), never that the agent read it: Claude Code emits `user.prompted` before
writing to the process, and the local adapter returns before its HTTP call completes, so neither event
nor send success proves receipt, and the document says so.

**R3.2 A snapshot is spent only by a send that went.** `thread_handoff_send` takes the snapshot under
the store's lock, dispatches, and on any dispatch error puts it back and answers with the runtime's own
words ("Nothing was sent: …; the packet is still prepared, press Send again or Hand off to prepare it
afresh"); the modal keeps the edited text. A busy destination (a turn running, a Thread that does not
accept input) is refused before the snapshot is taken. Where the runtime cannot confirm delivery the
response says "handed to <runtime>; whether it read it is the runtime's to report".

**R3.3 Provenance is a field, defaulting to the weaker claim.** `Refusal.provenance: Observed | Claimed`,
`#[serde(default = "claimed")]`, so a refusal from older JSON, from the webview's copy of a bundle or
from anywhere unstated reads as claimed. `Observed` is set only by `from_events` from this Thread's own
`permission.denied`. `carried_from: None` is never read as observed.

## Confirming review of revision 3 (2026-11-07, Codex): R3.3 closed; revision 4 for R3.1 and R3.2

**R4.1 A receipt names one prompt event, not a hash.** After the adapter accepts the prompt, the host
finds the `user.prompted` on the receiving Thread that arrived after this attempt began and hashes to
the sent bytes, and writes `handoff.received {prompt_event_id, edited, snapshot_built_at}` naming that
event's id. Read-back gives a receipt only to the event it names. A later identical prompt whose write
failed has no receipt, because a failed attempt writes none, and an earlier receipt names a different
event. If no such event is found the receipt is not written and the send's answer says so.

**R4.2 A snapshot is put back only when nothing reached the agent.** The refusals that come before any
byte is handed over put it back: the destination is busy or does not accept input, the snapshot is
unknown, the runtime's binary is not installed, the spawn itself failed. Any error after that point
leaves it spent and the answer says what is known: "The send failed partway (…); Tervin cannot say
whether <runtime> received the packet. Prepare it again to resend." Claude Code writes the first prompt
during launch, so a launch that fails after spawning is in this second group.

R3.3 is built in `handoff.rs`: `Refusal.provenance`, `Provenance::Claimed` as the default, set
`Observed` only by `from_events`; tests
`a_refusal_tervin_saw_is_observed_and_one_read_from_a_packet_stays_claimed` and
`a_refusal_stored_without_provenance_reads_as_claimed`.

## Confirming review of revision 4 (2026-11-07, Codex): no-go; what the build needs from the agent interface

R3.1 and R3.2 stay open, and the reason is below the handoff module:

- Claude, ACP and the local adapter emit `user.prompted` before `send_input` returns, Claude and ACP
  before the write itself; both Codex adapters emit none (the app-server's echo is dropped by name), and
  the host stores events asynchronously, so a lookup after the send can miss the event or find a
  different, identical one.
- The host flattens every launch and send error into a sentence, and `RuntimeError` cannot say whether a
  prompt left the process: ACP's busy refusal is `Protocol`, Codex's `Protocol` and `SessionEnded` can
  follow the write, `Io` carries no progress. Claude, ACP and the Codex app-server write the first
  prompt before launch returns.

**Revision 5 direction, a change to `AgentRuntime` / `AgentSession` across every adapter** (an
architecture change, planned and reviewed as its own step before 028 builds on it):

1. Sending a prompt returns the id of the `user.prompted` event it produced, and every adapter, both
   Codex paths included, emits exactly one for each prompt it sends, created by the adapter at the
   moment it hands the bytes over and returned to the caller rather than found later.
2. A failed send says how far it got: a typed `Dispatch { reached: NotSent | PossiblySent, cause }`
   carried through the host's launch and send paths without being flattened, so `thread_handoff_send`
   puts a snapshot back only on `NotSent`.
3. Then `thread_handoff_send` and the expanded preparation response, as revisions 1 to 4 describe.

## Built (2026-11-07 and 08): every review finding of the four stages, and where it went

Revision 5's interface was built first (`314db0c`), then the handoff send in four stages. Each stage's
plan holds its reviews in full, each finding with the test that holds its fix; this is the ledger of
all of them, so this document records every one as the goal for the build requires.

**Stage 1, Tervin owns a prepared packet** (`2797edb`, `a3642bc`;
`docs/superpowers/plans/2026-11-07-028-stage1-snapshots.md`). Codex, plan: no-go, 2 P1 (a retention
path bypassing invalidation; events not proving a Thread exists) and 3 P2 (integration scope, losses
outside `cut`, the excerpt count); then 1 P1 (the prune's check-after race) and 1 P2 (decode losses
hiding the overflow). Codex, diff: no-go, 7 findings (the excerpt line's late length, the line bound
outside `cut`, a second carried heading lost, a backslash lost per hop, quadratic carrying, one false
shortfall sentence, a sentence about stage 2) and then 4 more (a test that could not see the ceiling,
a remaining rescan, a second escaping asymmetry, a prune test that could not tell the race). Muse,
commit: GO for stage 2 on two conditions (events recorded during preparation, `cut` incomplete) and
two weak test names. All fixed, each with a test.

**Stage 2, `thread_handoff_send`** (`c11d0d5`, `1ed07f8`, `af00139`;
`docs/superpowers/plans/2026-11-07-028-stage2-send.md`). Codex, plan: no-go, 2 P1 (a forgotten packet
resurrected by a rename; the app-server's check-then-claim turn) and 4 P2; then 1 residual P1 (a
dropped send leaving the app-server refusing forever) and 2 P2. Codex, diff: no-go, 3 P2 and 1 P3 (an
unsaved receipt hiding a delivery; the receipt's identity from a replaceable registry; a Stop between
launch and send; two weak tests); then 2 P2 (Threads whose record failed to save; an unannounced empty
Thread) and the single-use test. Muse, commit: no-go, 1 P1 ("nothing sent" said of a possibly-sent
send) and 3 lower (the command undriven, the queued case a double, the fixture seeing only text). All
fixed, each with a test.

**Stage 3, read-back trusts only the receipt** (`2ab0a43`, `cadfb83`;
`docs/superpowers/plans/2026-11-07-028-stage3-readback.md`). Codex, diff: no-go, 2 P1 (a multi-line
agent name planting a line; the timeline folding a marked prompt into an unmarked one) and 2 P2 (a
later receipt rewriting the first; an edited packet losing its receipt). Muse, commit: no-go, 1 P1 (a
forged receipt sentence republished inside carried history) and 1 P3 (conflicting receipts last-wins).
All fixed, each with a test.

**Stage 4, the handoff window** (`3a0ef1b`, `82f82d8`;
`docs/superpowers/plans/2026-11-07-028-stage4-modal.md`). Codex, diff: no-go, 4 P2 and 1 P3 (edits lost
on a surface switch; an earlier send closing a newer window; a stale destination; focus not returned; a
destination test not testing its claim); then 2 P2 and 1 P3 (a window trapped by a send that never
returns; a dismissed window sending while animating out; resets and forgets). Muse, commit: no-go, 2 P2
(inputs editable during a send; a late prepare replacing a newer window) and 2 P3 (answers untested;
wording). All fixed, each with a test.

Out of this build, and still this spec's: US2's test lines and observers, US4's foreign packets, the
handoff edge in the Fleet graph, and the `## Packet` version line.

**Stage 4, Muse's confirming review of `82f82d8`: GO.** Its four findings closed. One new P3,
recorded rather than fixed: while a send to a running Thread is returning, that Thread can start a turn
and leave the destination list, and the "Sending to …" line then names the first remaining row instead.
The send already went to the Thread chosen (its target was captured at the press), and the notice after
it names that Thread, so only the line on screen during the send can be wrong. The fix is to keep the
destination's label on the window when the send starts and show that.

**Stages 1 and 2, Codex's confirming review at `acbc460`.** All seven findings of its last rounds
closed. Two new P2, both fixed: list items (diagnostics, tests, paths, commands, excerpt lines,
refusals, omissions) were rendered without `escape_headings`, so a multi-line diagnostic could put the
receipt sentence on a line of its own in a packet with no receipt; every rendered item is escaped now
(`a_multi_line_list_item_cannot_put_the_receipt_sentence_on_a_line_of_its_own`). And a handoff launch's
title ("Handoff from …"), which the local adapter reports as the Thread's task, stood in for the
packet's own task in the next packet; a packet's task now replaces a title
(`a_thread_launched_for_a_handoff_hands_on_the_packets_task_not_its_title`).

**Stages 1 to 3, Muse's confirming review at `acbc460`: GO for each.** Every earlier finding closed.
Three new P3: two comments describing `cut` as "everything left out" (corrected to what it holds); the
ACP tests returning early on a machine without `python3`, which CLAUDE.md asks of a test whose binary is
absent and which is recorded here rather than changed; and list items rendered unescaped, the same
finding as Codex's above, fixed with it.

**Where the verdicts stand.** Stage 1: Codex GO after its last round's two findings were fixed (above),
Muse GO. Stage 2: the same. Stage 3: Codex's diff findings fixed, Muse GO. Stage 4: Codex's diff
findings fixed, Muse GO. Every finding of every review is fixed or recorded in this document.

**Codex's confirmation at `3e1c020`: stage 2 GO; stage 1 one new P2, fixed.** Both earlier findings
closed. The new one came from that fix: refusal lines were escaped when written but not unescaped when
read back, so a refused action reading like a heading gained a backslash at every hop. `absorb_briefing`
unescapes each lifted refusal line
(`a_refused_action_that_reads_like_a_heading_keeps_its_words_across_hops`, over two hops).

**Codex's confirmation of that fix: CLOSED, stage 1 GO.** With it, every stage has GO from both
reviewers: stage 1 Codex and Muse, stage 2 Codex and Muse, stage 3 Muse (its Codex diff findings
fixed, above), stage 4 Muse (its Codex diff findings fixed, above). Verified on the whole tree:
fmt, clippy, lint, typecheck clean; cargo test 2438 passed, 0 failed; vitest 5362 passed, 0 failed.

**Stages 3 and 4, Codex's confirmation at `da722bb`: GO for both.** Every earlier finding closed but
one, and two P3, both fixed rather than recorded: clearing all Thread history kept the handoff window
and its now-dead packet (`forgetAllThreads` closes it; `clearing_thread_history_closes_the_window`);
and the "Sending to …" line recorded under stage 4 above is fixed, the destination's name now captured
on the window when the send begins (`the_sending_line_keeps_naming_a_thread_that_stops_taking_prompts_mid_send`).
Every stage now has GO from both reviewers and no finding open.

**Stages 3 and 4, Muse at `67fd821`: stage 3 NO-GO for one P1, stage 4 GO with two P3; all fixed.**
The P1: the agent's display name (`origin`, and the carried name) was interpolated unescaped into
"Worked on by …", and a pane program can report a name with line breaks, putting the receipt sentence on
a bare line of the next packet; every name is now its first line, escaped
(`an_agent_name_with_a_line_break_cannot_put_a_line_into_the_packet`). The P3s: a chosen destination
that stopped taking prompts fell back to the first row silently, and is now cleared with a sentence
(`a_chosen_destination_that_stops_taking_prompts_is_cleared_not_swapped`); and a stored, edited window
could be replaced by Hand off on another Thread, and is now shown on whichever Thread's panel is open,
so a second Hand off is behind its scrim (`a_stored_window_stays_on_screen_when_another_thread_is_selected`).

**Muse's confirmation of those fixes: stage 3 GO, stage 4 GO.** Every finding closed. Two leftovers,
fixed: a name reading like a heading gained a backslash per hop, because `worked_on_by` did not undo
the escape (`an_agent_name_that_reads_like_a_heading_keeps_its_words_across_hops`); and the stored-window
test could pass on a window that was only still animating out, so it now asserts after the exit.
With these, all four stages have GO from both reviewers on the code as committed, and no finding open.

## Stage 5, US2: every test line says who saw it (2026-11-08)

`docs/superpowers/plans/2026-11-08-028-stage5-observers.md` holds the design and its reviews in full.
Codex reviewed the plan seven times. Revisions 1 and 2 paired an exit with a run by command text and by
a start-time cutoff, and Codex showed both can certify the wrong execution; revision 3 replaced them
with a Block id the ACP terminal stamps on its own start, output and completion, made the packet read
only the events it is built from, and dropped the `blocks.exit_witness` column. Revisions 4 to 7 closed
undrained output, Codex output rebuilt from clamped chunks, a bounded ended-early cache, the absence
sentence, exec events reordered across turns, a repair that could erase a user's note, tags or
bookmark, an unread status rendered as a failure in a Block and in the packet, and keyed output
falling through to another command. In every round Codex found no route to "observed by Tervin"
without `exit_observed` on a completion with the same Block id.

**Recorded rather than fixed:** a Codex `aggregated_output` can already be capped by Codex before
Tervin sees it, so a multi-target run's counts can be short and nothing on the wire says so. The
reported sentence says those lines "may be partial"; a Tervin line is not affected, because its
counts come from the buffer Tervin drained itself.

**Codex, diff: NO-GO, two P2, both fixed.** The two pumps that feed `AgentBlocks` called `apply` only
when a Block started or finished, so a keyed Block closed by a failing Thread, and a late ending's
repair, never reached the Store or the window. And the end-to-end test could stop reading before the
test result arrived; it waits for the result and the turn's end. Codex's confirmation: both closed,
GO. Committed as `fda73f3`.

**Commit review of `fda73f3`: Claude, standing in for Muse.** Muse could not run: its subscription
quota was exhausted until 2026-11-09 00:00 UTC (request `8ee94437-58fe-44af-b5e9-8d1820a7c79d`), so a
fresh Claude reviewer took the same brief. NO-GO, three P2 and a P3, all fixed in the follow-up:

- Claude's adapter emitted a 0/0/0 `test.completed` for a test command that printed no summary, so a
  run that failed to compile reached a packet as "0 failed, as reported by Claude Code". It emits
  none now (`a_test_run_that_printed_no_summary_reports_no_count`).
- Output with no Block id fell back to the last record, which could be a terminal Tervin ran, so
  another command's error printed under an observed one. It falls back only to a record with no id
  (`output_with_no_id_never_lands_on_a_command_tervin_ran`).
- ACP reports a cancelled turn and a crashed agent with the same `thread.failed`, so closing keyed
  Blocks on it closed terminals that were still running, and a late ending then lost their output.
  The answer is subtraction: no Thread event closes a keyed Block. Its own completion always comes,
  because the waiter is Tervin's, and a session that ends kills its terminals first, which the waiter
  reports as terminated. With nothing closed early there is nothing to repair, so the late-repair path
  and `Store::finish_block` went, and the pump guards Codex's finding removed are back as they were
  (`no_thread_event_closes_a_running_terminal_block`).
- P3, the real waiter untested: `a_whole_buffer_yields_a_count_keyed_to_its_block_and_a_cut_one_none`
  drives it over a real pipe, and fails with the truncation check removed (checked by hand). The
  Codex exec batch held under the lock remains without a test: the race needs two turns' readers
  interleaving and has no deterministic driver. Recorded.

**Codex on that follow-up: NO-GO, one P2, fixed.** The guarantee had a hole older than this stage:
when the ACP agent process itself ended, Tervin killed none of the commands it had started for it, so
a watcher left behind kept running, its waiter never reported, and its Block said running for good.
The reaper now ends them as `shutdown` does, and says so in the session's diagnostics
(`a_command_left_running_by_an_agent_that_died_is_ended_and_reported`, which times out with the kill
removed). Codex found the other two fixes correct.

**Codex confirming that fix: GO, one P3, fixed.** Before it ran, a race of the same family was found
and closed: `shutdown` takes `stopping`'s write lock before it kills, which waits out a
`terminal/create` already past its check, and the reaper did not, so a command the agent asked for as
it died could be inserted after the map was cleared and escape. The reaper takes the lock first now.
No test drives that interleaving; Codex confirmed it from the source. Codex's P3: a terminal whose
command had already ended, but which the agent never released, was still noted "Terminated … because
the agent process ended", though nothing was killed. The note is written only when the kill reached a
waiter still waiting (`a_command_that_ended_on_its_own_is_not_said_to_be_terminated`, which fails with
the check removed: checked by hand).

**Muse's commit review of `fda73f3` and `40e2406`, once its quota returned: NO-GO, one P2 and two
P3, all fixed.** No P1: Muse traced every "observed by Tervin" to a reported, observed completion with
the same Block id.

- P2, the kill note could still lie. A send that succeeds proves only that the waiter had not run
  yet, not that the command was still running: a command that exited 0 just before cleanup could be
  noted "Terminated", or, if the waiter's select took the kill arm, reported "terminated by Tervin"
  with its real code thrown away. Tervin's kill is SIGKILL, which leaves no code, so a status with a
  code now wins over a kill (`Ending::of`, `a_kill_that_found_the_process_already_ended_keeps_its_exit`),
  and the note is written by the waiter, only when the ending is Terminated. The kill channel carries
  the reason, `None` when the agent asked. `Terminal.command` existed only for the old note and went.
  The race itself has no deterministic driver; the decision it reaches is what the unit test holds.
- P3, "the completion always comes" said more than the code: a teardown that stops the runtime can
  cut a waiter's 2-second drain short. Narrowed to "while the app runs", with why it is harmless: a
  Block is persisted only when it completes, so nothing stored says it is running.
- P3, the EOF half of "whole" was tested only by hand-fed input. `output_still_held_open_after_the_exit_yields_no_count`
  runs a command whose background child holds the pipe past the drain, and fails with the check
  forced true (checked by hand).

**Muse confirming those fixes: NO-GO, one P2 and three P3, all fixed.** The P2 was the same claim one
step further: a command that died of its own signal (an abort) just before cleanup, or a wait that
failed after the kill, still read as terminated, because `Ending::of` saw only the code. It takes the
signal now, and Terminated needs both a kill Tervin sent and a death by SIGKILL; anything else without
a code is NoStatus (the unit test gained the abort, the failed wait and a SIGKILL Tervin did not send).
The P3s: the note had moved after `reaped`, which `shutdown_and_wait` returns on, so a shutdown could
outrun it, and it is written before `reaped` now; a sender dropped unsent was read as the agent's own
request, and now carries a reason of Tervin's own (no path drops one unsent today, so this is read
from the code and has no test); and the tests did not show that a kill
the agent asked for writes no note, nor that a kill of Tervin's own does.
`a_command_the_agent_had_killed_is_terminated_with_no_note_of_tervins_own` drives `terminal/kill`
over the pipe and fails if that path passes a reason (checked by hand), and the orphan test asserts
its note.

**Muse's second confirmation: NO-GO, one P2 and two P3; the P2 and one P3 fixed, one recorded.** The
P2 was the last residue of the same claim: a death by SIGKILL is not proof the SIGKILL was Tervin's.
A process killed by something else (the OOM killer, a `kill -9`) just before cleanup, whose waiter
had not run, could still lose the select to the kill and be called terminated by Tervin. The kill
arm now reads the process's status first, and a process already ended keeps its own ending; a kill
counts only if `kill()` succeeded. What is left is the gap between that read and the kill, the width
of two system calls, against a process dying by someone else's SIGKILL in exactly it. Accepted.
P3, release with a command still running had no driver: the agent-kill test now runs
`terminal-released` beside `terminal-killed`. P3, recorded: on a platform without Unix signals,
`signal_of` is `None` and a kill yields an exit code there, so a kill would read as an observed exit,
and a test count could be offered from it.
Only macOS is exercised and no other platform is claimed (CLAUDE.md, Status); a port has to answer it.

**Muse's third confirmation: NO-GO, one P2 and three P3, all fixed or recorded.** P2: a `try_wait`
that failed went down the kill arm as if it had said "running", so the kill counted and the residual
was wider than stated. A kill now counts only when that read succeeded and said running and the kill
was delivered; a failed read still kills, and claims nothing about what ended the process. P3: the
doc on `terminate_terminals` and the `agent_blocks` header still said every terminal is reported
terminated, and now say each is reported as it ended. P3: a kill that fails leaves the waiter waiting
on a process that is in fact still running, so its Block says running exactly as long as it runs;
the header now says so instead of "always comes". P3: the non-Unix note above now says a count could
be offered as well. Not tested: the failed `try_wait` and failed kill have no driver on a real process.

## Stage 6, the `## Packet` line (2026-11-13)

Built as US1 says and as §5 says of the `## Packet` line, with no change to the IPC surface or the
event vocabulary. §5's captured v1 fixtures were not built here, nor earlier: see below. The host
sets a `PacketMark { from_thread, built_at }` on the bundle before `fit`, so the estimate counts
the section, which no cut touches; `to_prompt` writes it last; the mark is `#[serde(skip)]`, so
`HandoffResponse.bundle` is unchanged on the wire. `prepare_handoff` reads the clock once and
gives the same time to the text and to the snapshot, whose `built_at` is what the receipt
records. `absorb_briefing` reads only the format from the section, never the Thread or time,
which anyone can type; a briefing without one is v1, one naming another format is read as v1 with
a line under `## Not included`, and two `## Packet` headings are a record two hands touched, so
the briefing is carried whole, as for the other headings. Tests:
`a_packet_ends_with_its_format_and_where_tervin_built_it`,
`the_packet_section_survives_every_cut_and_is_counted_in_the_estimate`,
`a_briefing_in_a_format_this_tervin_does_not_read_is_read_as_v1_and_says_so`, and the real send
in `a_receipt_names_the_one_prompt_event_the_send_produced_and_says_unedited` now asserts the
section names its Thread and the receipt's time.

**Codex on the diff: GO, two P3, both fixed.** No P1 or P2: nothing read from a `## Packet` line
becomes evidence, the unknown-format line is fixed text, section bounds and nested histories read as
before, the response is unchanged on the wire, and no UI reads `## Not included` as the last section.
P3: the real-send test compared the two times to the second, so a second clock read would pass unless
a prepare straddled a second; it now compares the mark's time with the receipt's to the nanosecond,
and fails with a second `now()` (checked by hand). P3: the never-cut test reached only the first cut;
the all-cuts test and the still-over test now carry a mark and assert the section survives them.

**Commit review of `728367e`: Claude, standing in for Muse. GO, four P3; one fixed, three recorded.**
Muse could not run: its first attempt produced nothing in 30 minutes, and the retry was refused for
quota until 2026-11-16 00:00 UTC (request `bedc0bc3-bfc1-4e18-bd42-f9005402a3f7`), so a fresh Claude
reviewer took the same brief. No P1 or P2: no `## Packet` text reaches a receipt, origin, Thread or
time; the text and the receipt share one clock read; the estimate is over the text sent.

- Fixed: a briefing from before headings were escaped (`f595b26`) can hold a bare `## Packet` in an
  agent's own words, and was told it came "in a packet format this Tervin does not read", which is
  false of a v1 briefing. An unknown format is said only when the section names one; a section with
  no `Format` line, emptied or not Tervin's, is read as v1 and nothing is said, since the receipt
  already says whether the packet was edited. The read-back test gained that briefing, and fails
  with the old condition (checked by hand).
- Recorded: §5's captured v1 fixtures (`crates/agent-runtime/tests/fixtures/handoff-v1/`) do not
  exist. The tests' "v1" is today's text without a mark, not a briefing captured from `f595b26` or
  v2.2.0, so read-back of a real old briefing rests on reading the code. The ledger line above no
  longer claims §5 whole.
- Recorded: two bare `## Packet` lines in such an old briefing now count as a touched record and
  carry it whole, where before this stage its task and refusals were lifted. Old briefings with
  doubled headings of the other kinds already took this path.
- Recorded: an edited send still reads "Built by Tervin" over text a person changed; the next hop's
  packet says it was edited, from the receipt. The text cannot change after the person consented to
  it, which is the point of the window, so the line stays; the opening sentence has the same limit.

## Stage 7, US4: a Stint packet is shown as Stint's (2026-11-14)

T039 to T042, with no change to the IPC surface, the event vocabulary or any schema. A clone of
Stint at 9a72d30 was found on this machine (origin `QuintinBotes/stint`), so T039's stop does not
apply: `handoff.schema.json`, the three examples and `docs/packet.md:58-97` are vendored byte for
byte from `git show 9a72d30:<path>` under `crates/agent-runtime/tests/fixtures/stint/`, with a
`SOURCE`. The spec's Stint line numbers checked against the clone: the schema's `required` list,
the refusal `by` enum, `runBy`, the `askOfNext` bound, and `packet.md:58` as the rendering's first
line all hold.

`ContextBundle::from_stint(json) -> Result<ContextBundle, String>` maps as US4 says. The three
examples verified under `serde_json`'s compact form, but only because every number in them prints
the same in both languages: the research's risk was real for other packets, and Codex's review
below found it. The canonical form is now written out to match JavaScript's. Tests:
`a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate` (the three examples, a
`stint-rules` refusal, and the hop after), `a_changed_byte_fails_the_stint_hash`,
`an_unread_stint_version_builds_no_bundle`, `the_fields_checked_are_the_schemas_required_list`,
`a_stint_packet_outside_its_bounds_builds_no_bundle`,
`a_stint_packet_with_no_verification_says_so_and_draws_no_test_line`,
`the_stint_rendering_pasted_as_a_prompt_is_a_task`. Mapping Stint's rules to Tervin Rules, or
reverting `is_briefing`, each fails one of them (checked by hand).

Where this differs from the spec's text, and why:

- **No `left_out` or `ask_of_next` on the bundle.** They were US3's, and US3's send was replaced
  by the receipt (§1), so no Tervin Thread asks for either. On the bundle, an empty list would
  read as Tervin having looked. They live on a `ForeignPacket` with Stint's decisions and progress
  lines, `#[serde(skip)]` like `packet`, so `HandoffResponse` is unchanged on the wire. When a
  Tervin packet gains them, they move.
- **`is_briefing` is narrower than R11.** R11 required "handed over through Tervin" in the first
  paragraph. That turned a briefing a person had edited down to its opening sentence into a task,
  which `fit` may cut, where §R2.4 carries it whole; seven tests hold that. So a first paragraph
  is not Tervin's only when it names another tool ("handed over through Stint").
- **"run by Stint's daemon", not "verified by".** A red run is not a verification. The line has
  no skipped count, because Stint gives none and a zero would be Tervin's invention.
  `TestLine.skipped` holds 0 for it and the rendering does not show it.
- **The origin and the outcome.** "muse-code (meta, muse-spark-1.3) as implementer, via Stint run
  r2", and "Stint recorded the run as ended: killed." as the outcome, not the origin, because the
  renderer writes the two as one sentence.
- **Validation is of what is read.** The version, the `required` list, every field's type, the
  bounds on the lists, `summary` and `askOfNext`, the enums of `vendor`, `role`, `endedBy`,
  refusal `by`, `runBy` and `status`, and the `T-`, `r` and `D` id forms. Not checked:
  `additionalProperties`, `createdAt`'s format, the inside of `diffRef` and `cost`, and `to`,
  `sessionId` and `host`, none of which Tervin reads.
- **A `status: "not_run"` verification draws no line**, and **Not included** says Stint's
  verification did not run.
- **The hop after.** A Stint-rules refusal read back on the next hop has no gate phrase, so the
  existing reader keeps the line whole as its action, "refused by Stint rules: …" included, and it
  stays unattributed. The words travel; the field split does not.

Not built: T043, the Orbit report, which is blocked on spec 018's fixture; and a caller. Nothing in
the app reads a Stint packet until spec 025's route does.

**Codex on the diff: NO-GO, one P1, four P2 and one P3; all six fixed.** Each fix has a test that
fails with the fix taken out (checked by hand, one at a time).

- P1: `parse_refusal` finds a gate's phrase and the carried-from clause anywhere in a line, so a
  Stint reason saying ", stopped by Tervin Rules", or an action whose line break began a list item
  of its own, was read back on the next hop as Tervin Rules. `Refusal::line`, the one writer, now
  puts free text (action, reason, origin) on one line and takes the comma or bracket off any such
  marker inside it, which is stable across hops. It covers text from any source, not only Stint:
  a multi-line command refused by a runtime was split the same way before this stage.
  `text_inside_a_refusal_cannot_attribute_it_on_a_later_hop`, over two hops.
- P2: `serde_json` writes `1e-6` where JavaScript writes `0.000001`, and sorts keys by code point
  where JavaScript sorts by UTF-16 unit, so a correctly sealed packet could be reported as not
  matching. The canonical form is written out here (`stint_canonical`, `js_number`), and the
  shortcut that said no field could meet it is gone. The test reads `sealed-by-stint.json`, whose
  hashes were made by Stint's own `canonical.ts` at 9a72d30, so the check no longer rests on
  Tervin sealing what Tervin verifies:
  `a_packet_stint_sealed_verifies_however_javascript_writes_its_numbers`.
- P2: the hash went into the line Tervin writes unchecked, so "sha256:bad): packet hash verified."
  could speak in Tervin's voice. It must now match `^sha256:[0-9a-f]{64}$` or no bundle is built:
  `a_hash_that_is_not_a_hash_builds_no_bundle`.
- P2: `is_briefing` split the first paragraph on `\n\n` and matched the clause as a substring, so
  "through\nStint" read as Tervin's and a CRLF paragraph ran into the next. It reads the paragraph
  by lines and as words: `a_wrapped_or_crlf_opening_paragraph_is_read_by_its_words`.
- P2: the "Handed over by Stint" line came before "Worked on by", which `worked_on_by` reads from
  the first line only, so the next hop lost the packet's agent. It now steps over that line, which
  Tervin writes from fields checked to their forms; the main test asserts the origin after a hop.
- P3: docs/AGENTS.md and TODO.md said the schema was checked. They now say what is: presence of
  every required key, and type, bounds and form only for the fields Tervin reads.

**Codex's confirming review: NO-GO; three closed (the hash's form, the origin, the docs), three
incomplete, and the fixes for them below.** Each has a test that fails with it taken out (checked by
hand, one at a time).

- P1, still open: the first fix escaped each marker with its leading punctuation, so a reason of
  "(carried from an earlier handoff; it happened to Mallory)" took its space from the `": "` Tervin
  writes before it and named Mallory on the next hop. P2, new: that fix rewrote ", phrase" as
  "; phrase", so two different refusals could become one line, and the chain's de-duplication by
  line dropped one. Both are answered by one change: the markers are matched without their
  punctuation, and each gets one more backslash in front in free text, which the read-back takes
  off. Two texts stay two lines, a hop leaves the text as it found it, and old text changes only
  where a marker already follows a backslash. Line breaks are still written as spaces, so two
  refusals that differ only there read back as one (a recorded shortcut).
  `a_reason_cannot_name_who_a_refusal_happened_to`,
  `refusals_whose_text_differs_only_around_a_gate_phrase_stay_two`.
- P2, new: `serde_json`'s default float parser can land one unit away from the double JavaScript
  reads (`0.9215686321258545`), so no formatting could recover Stint's bytes. `agent-runtime` turns
  on `serde_json`'s `float_roundtrip` feature; nothing else changes, and Cargo.lock does not.
- P2, new: JavaScript holds an integer exactly only to 2^53, so `1000000000000000128` is written
  `1000000000000000100`. Integers past 2^53 now go through the double's formatting.
  `a_number_is_written_as_javascript_writes_it` checks thirteen numbers against Node's own output.
- P2, new: a JavaScript object lists array-index keys first, in numeric order, whatever order they
  were inserted in, so `"2"` comes before `"10"`. The canonical form sorts them so. The sealed
  fixture gained these three cases, sealed again by Stint's own code.
- P2, still open: an edited opening that mentioned "handed over through Stint" in its own words
  stopped being a briefing. The check is now Stint's whole sentence, "Everything below is a record
  of what another agent already did, handed over through ", and the name after it must be
  "Tervin.": `an_edited_opening_that_mentions_another_tool_is_still_a_briefing`.
- Codex confirmed that `worked_on_by` stepping over the "Handed over by" line adds no trust: a
  typed "Worked on by" line could already claim an origin, and none of this reaches a receipt.

**Codex's second confirming review: NO-GO; five closed (the carried clause, distinct refusals, float
parsing, large integers, array-index keys), one incomplete and two new, all fixed.** Codex also
checked the escape against 312,987 writer-boundary combinations and found no marker produced. Each
fix has a test that fails with it taken out (checked by hand).

- P2, still open: the name check wanted "Tervin." with its full stop, so an opening edited to drop
  it stopped being a briefing. It now reads the word after the clause, whatever punctuation follows:
  `an_edited_opening_that_mentions_another_tool_is_still_a_briefing` gained that opening.
- P2, new: when a double lies exactly halfway between two shortest spellings, JavaScript takes the
  even one and Rust's formatter took the odd (`1.00000762939453125`: `…312` against `…313`).
  `even_of_a_tie` reads the double's exact expansion and takes the even spelling when it also reads
  back as the same double. Three ties are in `a_number_is_written_as_javascript_writes_it` from
  Node's output, and one is sealed by Stint.
- P2, new: Stint's `sortKeys` assigns into `{}`, where an own `__proto__` key never becomes an own
  property, so its canonical form has none at any depth; Tervin's kept it. It is now skipped.
  Sealed by Stint in the fixture.

**Codex's third confirming review (scoped to those three): NO-GO on one P2; the other two closed.**
Codex checked 98,808 doubles against Node, subnormals, carries into a new power of ten and exact
ties included, with no mismatch, and found the `__proto__` handling matches Stint at every depth.
The P2: a name the person quoted or bolded (`"Tervin"`, `**Tervin**`) read as an empty first word,
which counted as another tool. The check now takes the first word after the clause, past any
punctuation, and only a name other than Tervin's makes the document someone else's; no name is an
edit, not a claim. `an_edited_opening_that_mentions_another_tool_is_still_a_briefing` holds both
(it fails under the previous rule, and without the no-name rule; checked by hand). Not sent back to
Codex a fourth time: the change is the three lines of that check, and the commit review sees it.

**Verified on the tree committed:** `cargo fmt --all --check`, `cargo clippy --workspace
--all-targets` (no warnings), `pnpm lint` and `pnpm typecheck` clean; `cargo test --workspace
--no-fail-fast` 91 binaries, 2489 passed, 0 failed; `pnpm exec vitest run --maxWorkers=4` 375 files,
5366 passed and 1 failed. The failure was
`specs.files.dom.test.tsx > offers_no_save_while_the_box_still_holds_what_the_file_holds` ("Unable to
fire a click event"), at a load average of 15 to 17; the file passed 16 of 16 in each of five runs on
its own, the full suite passed 5367 of 5367 on the tree before the last three-line change, and this
stage touches the UI only in the `Observer` type. Recorded as load. Earlier in the stage,
`real_shells::a_nested_sh_still_reports_and_a_nested_zsh_does_not` failed twice in full runs (the
nested `sh` had not drawn its prompt when the line was typed) and passed 5 of 5 alone both times.

**Commit review of `56f9162`: Claude, standing in for Muse (quota until 2026-11-16 00:00 UTC).
NO-GO on one P1; one P2 and four P3 besides; all six fixed in a follow-up.** Each fix has a test
that fails with it taken out (checked by hand, one at a time).

- P1: Stint's schema allows a line break in any string, and `escape_headings` keeps every line
  that is not a heading. A verify command could put a bullet byte-identical to "exit 0 observed by
  Tervin in Block …" into `## Tests`, and a `done` item could put an unprefixed line under "Worked
  on by". Every Stint string shown outside a refusal is now put on one line as it is read, with a
  break written as ⏎: `a_stint_string_with_a_line_break_cannot_put_a_line_beside_tervins` (a fake
  observation in the command, a fake sentence in `done`, a heading in a risk, an origin in a path).
- P2: the window's test-run line counted every line not Tervin's as "as the agent reported them",
  so a Stint daemon line would read as the agent's report once spec 025 routes one there. Only
  `runtime` lines count as reported now, and another tool's runs are counted as their own when
  there are any: `another_tools_test_run_is_counted_as_its_own_and_never_as_the_agents_report`.
- P3: `## Left out` and `## Ask of next` did not name Stint, though the doc comment said they did;
  they are `## Left out, per Stint` and `## Ask of next, per Stint`, and AGENTS.md says which Stint
  fields go under Tervin's own headings, as the spec maps them.
- P3: an empty `carriedFrom`, which the schema allows, built no bundle; it now names the packet's
  own agent: `an_empty_carried_from_names_the_packets_own_agent`.
- P3: AGENTS.md said the verification is always one test line; it says what happens when it did not
  run.
- P3: a refused command's line breaks were written as spaces, so `cd /tmp` then `rm -rf x` was shown
  as the different command `cd /tmp rm -rf x`. A break is now a visible ⏎ that the next hop turns
  back into a break; a break after `k` backslashes is written as `2k` and a ⏎, and a literal ⏎ as
  `2k + 1` and one, so every text reads back as itself. The shortcut that recorded the old loss is
  gone: `a_refused_command_keeps_its_line_breaks_visible_and_across_hops`.

Not addressed: lone-surrogate JSON, which `serde_json` refuses and JavaScript accepts, so such a
packet builds no bundle ("not a Stint packet: …") rather than a wrong one.

**Codex on the follow-up: NO-GO, one P1 and one P2; both fixed, not yet re-reviewed.** Codex found
the other four fixes sound (observer counts disjoint, strip wording unchanged without foreign runs,
empty `carriedFrom`, headings and docs), and the line-break codec injective on 16,105 combinations.

- P1: `stint_one_line` and the refusal codec broke only on `\r` and `\n`, but a webview and a model
  also break at U+2028, U+2029, NEL, the vertical tab and the form feed, so a Stint string could
  still start a line beside Tervin's (a receipt sentence, a test line). `is_line_break` names all of
  them and both paths use it; every terminator reads back as `\n` (the recorded shortcut).
  `a_stint_string_with_a_line_break_cannot_put_a_line_beside_tervins` gained them.
- P2: the decoder turned a literal ⏎ in an older briefing's refusal into a line break and took
  backslashes off it. ⏎ is decoded now only in a briefing whose `## Packet` section names
  `tervin.handoff/2`, which has never left this branch, so the encoding is part of that format;
  a v1 briefing's refusal text reads exactly as before:
  `a_line_break_mark_in_an_older_briefing_is_the_character_it_was`. Each fix fails its test when
  taken out (checked by hand).

**Verified on the follow-up committed:** fmt, clippy (no warnings), lint and typecheck clean;
`cargo test --workspace --no-fail-fast` 91 binaries, 2493 passed, 0 failed. The UI suite last ran
before the two Codex fixes, which touch only Rust, and passed 375 files, 5368 tests. Codex has not
yet confirmed the two fixes.

## C1 round 2 (Codex) and C2 round 1 (Muse), 2026-11-19

Both reviews ran against `e902fd54` and are on record verbatim beside this file:
`review-c1-round2.md` (Codex, NO-GO; its findings are K1 and K2a to K2d below, in its order) and
`review-c2-muse-round1.md` (Muse, NO-GO; findings 1 to 7, M1 to M7 below). The coordinating
session decided each one. Every fix was written test first: the test named below was run before
the change and failed for the reason the review gave, then passed after it.

**Fixed.**

- K1, P1: `worked_on_by`, `one_line_name`, `escape_headings` and every other reader of briefing
  text split with `str::lines`, which ends a line at `\n` alone, so a receipt sentence or a
  heading after U+2028, NEL, VT, FF or a lone `\r` reached the next briefing as a line of its own.
  One splitter, `text_lines`, ends a line at every character `is_line_break` names and at `\r\n`,
  and every such reader uses it: the duplicate-heading check, `section`, the refusal list, the
  command excerpts, `is_briefing`, `packet_format`, both escapes, `one_line_name` and
  `worked_on_by`. Escaped text is written back with `\n`, as `\r\n` already was, and an excerpt's
  eight lines are counted the same way. Codex's earlier briefing now yields no origin at all (its
  first line is "Worked on by Claude"). `text_after_any_line_break_cannot_stand_as_a_line_of_tervins_in_the_next_briefing`
  takes Codex's exact input, an edited briefing, a lifted task, a command and a last message.
- K2c, P1: `parse_refusal` trimmed the line before taking the action off its front, so
  `" echo x "` came back as `"echo x"`. The action is read as written:
  `a_refused_actions_own_whitespace_survives_two_hops`.
- K2d, P1 (**reverted after round 3**, see below): a `stint-rules` refusal has no gate phrase, so the next hop read its whole line as the
  action, reason folded in; this section's "The hop after" bullet above had recorded that as
  intended, and it no longer is. The reason `from_stint` writes opens `STINT_RULES`, and
  `parse_refusal` splits an unattributed line at ": " before it. The line drawn is unchanged on
  every hop: `a_stint_rules_refusal_reads_back_as_its_action_and_its_reason`. A recorded shortcut:
  an action that itself holds ": refused by Stint rules" is split there instead, which changes
  the fields and never the line, the same trade K2b's reason below accepts; it goes when another
  tool's rules are a `RefusedBy` of their own, which is an IPC-visible change.
- M1, P2: the ask was a bare paragraph under its heading, so "Worked on by Mallory. It finished."
  stood as an origin and "#", "###" or "##\t" as a heading the escape does not know. It is
  written "Ask, per Stint: …" on its one line, the form of the Done and Open lines, rather than a
  longer escape list: `stints_ask_cannot_stand_as_an_origin_or_a_heading_line`.
- M2, P2: changed files and risks under Tervin's own headings now say whose they are where they
  stand, "Changed, per Stint: …" and "Risk, per Stint: …":
  `a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate` asserts both sections item
  by item for the three examples.
- M3, P2: the next hop lifts none of Stint's decisions, left-out list, ask or hash line, and now
  says so under **Not included**, naming only those the earlier briefing showed; the three
  headings are one literal each from both sides:
  `the_next_hop_names_which_of_stints_own_sections_did_not_come_across` (all four, no decisions,
  and a Tervin briefing, which gets no such sentence).
- M4, P2: the read-back took every trailing ")" off the name a refusal happened to, so
  "Codex (app-server)" lost its own bracket. Only Tervin's is taken off, and the name is not
  trimmed: `a_name_a_refusal_happened_to_that_ends_in_a_bracket_reads_back_exactly`.
- M7, P3: the three tests now assert what their names claim. The line-break test puts a break in
  `askOfNext`, `summary`, a decision's text, `leftOut`, `open`, `from.model` and `from.adapter`;
  the no-verification test covers `status: "not_run"`; the main test asserts the outcome and the
  Done and Open lines for all three examples. Each passed on the tree as it was, so each was
  checked by hand instead: taking `stint_one_line` off any one of those seven fields, drawing a
  `not_run` verification, fixing the outcome to "killed" or dropping the Open line each fails one.

**Kept, and said.** K2a, P1: every line terminator in a refused command is written as the one
mark and read back as `\n`. That is the shortcut be48840 recorded, and it stays. (This paragraph
first said it stays because refused commands are typed at Unix shells; round 3 showed that does not
make them equal: `printf '%s' 'a\rb'` writes `61 0d 62` and its LF form `61 0a 62`. It stays as a
change to the command's bytes that is said, not as one that makes no difference.) M5, P3, was that
the documents overstated it. `docs/AGENTS.md` and the
comment on `refusal_text` now say what comes back, including that two refusals differing only in
their terminator are one on the next hop, and that a decision is shown with ⏎ where its line
break was rather than verbatim. M6, P3: `docs/AGENTS.md` says the window counts another tool's
runs as their own kind, and the comment on an empty `carriedFrom` says it is read as the packet's
own agent, which is what the code does.

**Declined.** K2b, P1: a briefing with no format whose text ends in an exact `## Packet` section
naming `tervin.handoff/2` is read as /2, and a literal ⏎ in its refusals is decoded as a line
break. No mechanism is added for it. The line drawn is the same on every hop, as Codex's own
example shows; only the value in memory differs. Where a briefing's text came from cannot be
proved by parsing it, and a person may edit a briefing, so any check here would be another
reading of text anyone can type. `56f9162` wrote /2 with literal ⏎ and never left this branch.

**Found besides, not addressed.** A Tervin Thread's own test suite or command that holds a line
break can still stand a bullet of its own under `## Tests` or `## Commands run`, a fake "observed
by Tervin in Block …" line included: `escape_headings` stops only headings and the receipt
sentence, and the one-line rule is Stint's alone. Seen by reading, not run. And a Stint
`unattributed` refusal with a reason still reads back with the reason inside the action, as
K2d's did, because nothing marks where its action ends; the line is unchanged across hops.

**Verified:** `cargo test -p agent-runtime --lib handoff` 102 passed, 0 failed (96 before);
`cargo clippy -p agent-runtime --all-targets` with no warnings; `cargo fmt -p agent-runtime`. The
workspace suites and vitest were not run here: the coordinating session runs those one at a time.

## Round 3 on the C1 and C2 fixes (2026-11-19, Codex), the last under the cap: NO-GO, and what was done

Recorded verbatim in `review-c1-c2-round3.md`, against `9608e501`. Closed: K2d, M1 to M7. Round 3 is
the last of three on this surface, so nothing below was reviewed again. The owner's rule decided each:
take a change out rather than add mechanism, and defer what is still open with its finding. #239
holds the four deferred items with their inputs.

- **New P1, introduced by the K2d fix: reverted.** The split at ": refused by Stint rules" took
  part of an `unattributed` action that held those words and dropped its trailing space, so the
  line drawn changed on the next hop. K2d's own finding changed only the fields read back, never
  the line. The fix (`d6e17984`) is reverted, with its test, and K2d is deferred (#239, item 4):
  the proper fix is a `RefusedBy` for another tool's rules, which is an IPC-visible change.
- **K1, still open as a variant (P1): deferred** (#239, item 1). The fix closed round 2's example,
  and its splitter now also finds a heading after a U+2028 in an older briefing's last message,
  which today's writer would have escaped. Only briefings written before this change can hold one.
  Kept, because reverting it reopens round 2's example in every briefing, not only old ones.
- **K2c, still open as a variant (P1): deferred** (#239, item 2): the section reader trims the
  last refused action before the parser sees it.
- **New P2, the hash line: deferred** (#239, item 3): a bare "Handed over by Stint" line is
  enough for **Not included** to name a hash that was never shown.
- **K2a: the rationale corrected** in the paragraph above and in `docs/AGENTS.md`. The shortcut
  stands.
- **K2b: the reason held** in round 3.

**Verified after the revert:** `cargo test -p agent-runtime --lib handoff` 101 passed, 0 failed (102
before the revert, less the one reverted test). The workspace gates run with the wave 0 merge.

## After the cap: #237 and #239 (2026-11-20)

Both issues were taken up on `fix-misc-issues` under a review cap of their own, recorded in
`specs/fix-misc-issues/` (`plan.md`, and `review-round<N>.md` verbatim; round 3 said NO-GO). What
landed: every reader of a briefing finds Tervin's structure at `\n` alone and takes a value out of
one of its lines whole or not at all; the refusal list is read as written, and a reason exactly as
written after its `": "`; the hash line is read only in the form `from_stint` writes; a format is
named only by a last `## Packet` section in the writer's words; and every per-item field that came
from outside is written on one line. What did not: K2d and #237's second item (a refusal with a
reason and no gate reads back with the reason in its action), whose fix needed a format 3 that round
3 still found a way into, and an indented hash line. Both are on #239 with their inputs.
