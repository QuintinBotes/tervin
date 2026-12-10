# 028 stage 3: read-back trusts only the receipt

Written 2026-11-07. Builds `specs/028-handoff-packet/redesign.md` R2.1, R3.1 and R4.1 on stage 2's
receipt. No change to the IPC surface or the event vocabulary: `handoff.received` exists (stage 1) and
has one writer (stage 2).

## The rule

The sentence "a packet Tervin built and handed over unedited" (or "... edited before it was sent") is
said of exactly the `user.prompted` event a `handoff.received` names by `prompt_event_id`, and of
nothing else. Not of a prompt whose text looks like a packet, contains a `## Packet` line or a hash, or
is identical to one that has a receipt. It says where the text came from and that it was handed over,
never that the agent read it.

## Two readers, one rule

1. **The next packet** (`agent-runtime/src/handoff.rs`). `from_events` collects the receipts first
   (`prompt_event_id` to `edited`), because the pump may store a receipt before or after its prompt.
   When it absorbs a briefing from a `user.prompted` a receipt names, the bundle records
   `received_from_tervin: Option<ReceivedPacket { edited }>` (`#[serde(default)]`), and `to_prompt`
   adds one sentence to `## Where it got to`: "This Thread began from a packet Tervin built and handed
   over unedited." or "... a packet Tervin built, edited before it was sent." A briefing with no
   receipt is absorbed as today and gets no sentence. Refusals lifted from it stay `Claimed` either way
   (R2.3: a receipt does not promote a claim).
2. **The timeline** (`ui/src/components/ThreadPanel.tsx`). The panel builds the same map from the
   Thread's events and hands `TimelineRow` the receipt for its event, if any. A prompt row with one
   shows the sentence beside its summary (`data-testid="thread-event-receipt"`), worded in
   `ui/src/lib/strings.ts`; every other row shows nothing new.

## Tests

- `handoff.rs`: `a_received_packet_is_said_to_be_tervins_only_when_a_receipt_names_its_prompt`;
  `a_forged_packet_line_or_hash_in_a_prompt_earns_no_receipt_sentence`;
  `an_identical_later_prompt_without_a_receipt_gets_none` (two identical briefings, the receipt naming
  the first); `a_receipt_arriving_before_its_prompt_still_counts`; `an_edited_packet_is_said_to_be_edited`.
- `ui/src/components/threadpanel.receipt.dom.test.tsx`: the mark on the named prompt only; none on a
  prompt from a terminal pane (a `user.prompted` with no receipt, as pane observation records one); none
  on an identical later prompt; "edited" when the receipt says so.

## Not in this stage

The modal (stage 4).

## Built (2026-11-07)

As planned. `ContextBundle.received_from_tervin` and `ReceivedPacket` in `handoff.rs` (exported), the
receipt map and the row mark in `ThreadPanel.tsx`, two strings. Tests: five in `handoff.rs` and five in
`ui/src/components/threadpanel.receipt.dom.test.tsx`, each case named in the plan.

## Review of the built change (Codex): no-go, four findings, all fixed

1. **P1, a multi-line agent name carried a line of its own into the next packet.** `worked_on_by`
   reads the first line only (`a_name_that_runs_over_a_line_cannot_carry_the_sentence_into_the_next_packet`).
2. **P1, the timeline folded a marked prompt and an identical unmarked one into one row.** A prompt a
   receipt names is never grouped with its neighbours
   (`keeps_a_marked_prompt_apart_from_an_identical_one_beside_it`, both orders).
3. **P2, a later receipt rewrote how the Thread's work arrived.** The first packet the Thread was given
   decides (`the_first_packet_decides_and_a_later_receipt_does_not_rewrite_it`), and the sentence says
   "the handoff this Thread was given", not that it began with it, since a packet can reach a running
   Thread.
4. **P2, a packet edited past its opening sentence lost its receipt in the next packet.** A receipt
   makes a prompt a packet whatever its text says (`a_packet_edited_past_its_opening_is_still_tervins_by_its_receipt`).
Also held now: a receipt never makes a lifted refusal observed (`a_receipt_does_not_make_a_carried_refusal_observed`).

## Verified (2026-11-07)

Verified on the whole tree: fmt, clippy, lint, typecheck clean; cargo test 2433 passed, 0 failed; vitest 5332 passed, 7 failed, recorded as load: the load average was 225 to 250 (six `node -e for(;;){}` busy loops and two other projects' suites from other sessions), the failing set changed between runs, and all five files passed alone with one worker (88 of 88); none of them is in code these changes touch.

## Muse's review of `2ab0a43`: no-go, one P1 and one P3, both fixed

- **P1, a forged receipt sentence republished verbatim inside carried history.** `reads_as_heading`
  now also matches the start of Tervin's receipt sentence, so a copy of it in a task, a message or a
  carried history is escaped exactly like a heading: kept, round-tripped, and never a bare line of the
  next packet. `a_forged_receipt_sentence_in_carried_text_is_never_a_line_of_tervins` covers an edited
  briefing carried whole and a well-formed packet hiding it in its own carried section.
- **P3, two receipts for one prompt resolved last-wins.** "Edited" is never upgraded to "unedited", in
  `handoff.rs` and on the timeline (`two_receipts_for_one_prompt_never_upgrade_edited_to_unedited`,
  `never_upgrades_edited_to_unedited_when_two_receipts_name_one_prompt`).
