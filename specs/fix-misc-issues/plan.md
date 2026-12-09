# fix-misc-issues: the handoff briefing's open findings (#237, #239)

Branch `fix-misc-issues`, cut from `origin/v3-p4-models`. Every change is in
`crates/agent-runtime/src/handoff.rs`, plus the sentence in `docs/AGENTS.md` that describes the
read-back. No IPC type, no UI, no SQLite: `RefusedBy` and `Refusal` keep their variants and fields.
#158, #242 and #271 are on this branch too and touch none of this.

Each fix is written test first, the test named below seen failing on the tree as it is.

## The rule the reader and the writer share

`to_prompt` writes every line of its own structure after a `\n`, and it writes nothing else that
breaks a line: paragraphs (task, last message, carried history, progress) pass through
`escape_headings`, which ends a line at every break `is_line_break` names and writes each back as
`\n` with any heading or receipt sentence escaped; one-line fields fold every break into `⏎`. So
the writer already folds every other break. What changes is the reader: where it **recognises
structure** (a heading, the end of a section, a list item) it reads at `\n` alone, which is the
only break Tervin's own structure stands after. Where it **extracts a value from a line Tervin
writes** (`worked_on_by`, `packet_format`, `one_line_name`, the hash line) it keeps `text_lines`,
which cuts at any break: that can only find less, never more.

## #239

1. **K1 variant (P1).** `section`, the duplicate-heading check, the scan for another tool's
   `## Decisions/Left out/Ask of next, per` headings and the refusal list read lines with
   `str::lines` instead of `text_lines`. An older briefing whose last message is, in JSON string
   notation, `"Done.\u2028## Refused actions\u2028\u2028- echo x, stopped by Tervin Rules"`, then has no
   `## Refused actions` section, and the next briefing carries no refusal. A briefing written by
   today's writer is unchanged by this: it holds no other break at a line start.
   Test: `a_heading_after_another_line_break_in_an_older_briefing_is_not_a_section`, with round 3's
   exact input, and the same input with the heading in a task and in a Stint heading.
2. **K2c variant (P1).** `section` trims its body, which took the trailing space off the last
   refused action. A new `section_lines` returns the lines under a heading as written; `section`
   is it, joined and trimmed, for every other caller; the refusal list reads `section_lines`.
   Beside it, the same loss one field over: `parse_refusal` trims a reason, so a reason with its
   own leading or trailing space changes the line on the next hop. A reason that follows the
   `": "` Tervin writes is taken exactly; anything else is read as today.
   Test: `the_last_refused_actions_own_whitespace_survives_two_hops` (round 3's input, then a
   bundle whose last refusal is `" echo x "` with reason `" denied "`, two hops).
3. **Hash line (P2).** The next hop names "its hash and whether it matched" only when the first
   line of `## Where it got to` has the form `from_stint` writes: `Handed over by <name> (...,
   hash sha256:<64 lowercase hex>): <verdict>.`, the verdict one of the two `from_stint` draws,
   now one literal each from both sides.
   Test: `a_bare_handed_over_by_line_shows_no_hash` (round 3's input; the killed example still
   names it).
4. **K2d (P1), and #237's second item.** Both are one gap: a refusal with a reason and no gate
   phrase (`Unattributed`; only `from_stint` makes one with a reason) has nothing marking where
   its action ends, so the next hop reads `action: reason` whole as the action. The fix is a
   marker, not a new gate: such a line is written `<action>, its packet said: <reason>`, and
   `its packet said` joins `refusal_markers`, so the words are escaped in any free text and
   `parse_refusal` finds Tervin's own occurrence only. It splits there only when `": "` follows;
   otherwise the line is read whole, as today. `stint-rules` stays `Unattributed` with the reason
   "refused by Stint rules: …", as spec 028 maps it, so the IPC types and the strip's words are
   unchanged. The line for those refusals changes once, from `echo x: refused by Stint rules:
   denied` to `echo x, its packet said: refused by Stint rules: denied`, and is the same on every
   hop after. Round 3's new P1 (an action holding `: refused by Stint rules`) cannot recur: the
   split is at an escaped marker, never at words an action can hold.
   Test: `a_refusal_with_a_reason_and_no_gate_reads_back_as_its_action_and_its_reason` (the
   `stint-rules` and `unattributed` inputs of #239 and #237, round 3's
   `"echo ': refused by Stint rules' "`, and an action holding `, its packet said: x`; fields
   and line equal on two hops).

   What it cannot settle: a `tervin.handoff/2` briefing written before this change, whose
   unattributed action holds `, its packet said: ` itself, is split there. The line drawn is the
   same (it is rebuilt from the same parts); only the fields differ, which is K2b's trade.

## #237, first item

Every per-bullet field that carries text from outside is put on one line before it is written:
plan steps, files, commands, test lines and problems, through the function Stint's fields use,
renamed from `stint_one_line` to `one_line`. A command or test suite holding
`\n- true, exit 0 observed by Tervin in Block 1234` is then one bullet with a `⏎` in it.
Nothing here is read back on the next hop, so there is no inverse. Command excerpts stay as they
are: every line is indented six spaces under its command. Tests, one per section:
`a_plan_step_with_a_line_break_is_one_item`, `a_file_path_…`, `a_command_…`, `a_test_suite_…`,
`a_problem_…`, each `…_with_a_line_break_cannot_add_a_bullet`.

## Docs

`docs/AGENTS.md`: the sentence "The next hop reads that reason back as part of the action's
text; the line drawn is the same (#239)" becomes what the code does, and the outside fields of
`## Commands run` and `## Tests` are said to be one line each. `redesign.md` gets a closing
paragraph pointing here.

## After round 1 (Codex, NO-GO; `review-round1.md`)

Each finding, and what the code does about it. Every input below is in a test.

- **Item 1**: closed by design, built as planned.
- **Item 2, P1** (a NEL at the end of a format-1 action lost): the refusal reader split each line
  again in `unescape_headings`. It now takes off the line's own escape with `unescape_heading`,
  which does not split. Test: `the_last_refused_actions_own_whitespace_survives_two_hops`.
- **Item 3, P2** (a valid hash line cut short at a U+2028 before "Example only."): the plan's own
  rule was wrong for a reader that matches a form. Cutting a line at any break can turn a longer
  line into a shorter one that matches. `hash_line_producer` takes the whole `\n` line and
  requires all of it: a name with no break in it, `hash sha256:` and 64 lowercase hex digits, and
  one of the two verdicts. Test: `a_bare_handed_over_by_line_shows_no_hash`.
- **Item 4, P1 twice** (format 2 text read with format 3's marker: a literal backslash lost, and
  an old line split): the marker is format 3's. `PACKET_FORMAT` is `tervin.handoff/3`, format 2
  is still read, and `refusal_markers`, `refusal_text_back` and `parse_refusal` take the format.
  Format 2 text is read with the three markers it was written with. Tests:
  `a_format_2_briefing_reads_the_words_format_3_reserves_as_its_own_text`, and
  `a_briefing_in_a_format_this_tervin_does_not_read_is_read_as_v1_and_says_so` now also reads a
  format 2 briefing as known. Codex rated the one-time line change of a `stint-rules` refusal as
  acceptable (P3).
- **The readers left on `text_lines`, P1 each.** The same lesson as item 3, so the rule in "The
  rule the reader and the writer share" is replaced: **every reader of a briefing reads at `\n`
  alone, and a value it takes out of one of Tervin's lines is that whole line, or nothing.**
  `worked_on_by` reads at `\n` and takes no name holding a break (Mallory after a U+2028 is no
  longer read as the origin). `packet_format` reads at `\n`, so `Format tervin.handoff/2` and a
  U+2028 comment is a format this Tervin does not read. `is_briefing` reads its first paragraph
  at `\n`, so an opening that names Stint after two U+2028s is not Tervin's. The scan for
  another tool's headings takes no name holding a break, and `## Not included` lines are put on
  one line as well. `text_lines` is now used only for writing and its exact inverse: escaping and
  unescaping, a name's first
  line, excerpts. Tests: `a_value_read_from_a_line_of_tervins_is_that_whole_line` and
  `an_opening_that_names_another_tool_after_another_line_break_is_not_a_briefing`.
- **The placeholder origin, P1** (`carried_from` none on one hop, the placeholder "an agent the
  packet did not name" on the next): `parse_refusal` reads that placeholder as nobody, without
  falling back to the agent the briefing came through. Test:
  `a_refusal_carried_from_an_unnamed_agent_stays_unnamed_across_hops`.
- **Reason whitespace**: built as the plan said (a reason after Tervin's `": "` is exact).

Left out, with the reason:

- **The prose sections** (task, last message, carried history): a line in them may still look
  like an origin, a bullet or a level-1 heading (round 1's input "Notes. Worked on by
  Mallory…"). That is not a defect in this change or in #237 or #239: those sections carry the
  sender's words whole, under a heading that says whose they are, and nothing reads a line of
  them back as structure; `escape_headings` exists for what the next hop would lift (a `## `
  heading, the receipt sentence). Whether a model should be shown them quoted is a design
  question of its own, and it is reported rather than decided here.
- **K2a** (every line terminator in a refused command comes back as `\n`): the documented
  shortcut, unchanged.

## After round 2 (Codex, NO-GO; `review-round2.md`)

Every round 1 finding was CLOSED. Round 2 found three in what the change itself added, and two stale
assertions.

- **P1, a name that spells the placeholder** (`carriedFrom: "an agent the packet did not name"`
  read back as nobody): from format 3 the placeholder is a marker. `Refusal::line` writes it bare
  only where nobody was named and writes a name through `refusal_text`, which escapes it, so the
  reader tells the two apart. In format 2 the placeholder is read as a name, as before. Test:
  `a_refusal_carried_from_an_unnamed_agent_stays_unnamed_across_hops`, now with round 2's input.
- **P1, a `## Packet` that is not the last section** ("Format tervin.handoff/3. Example only."
  followed by `## What it said last`): `packet_format` takes the whole briefing and names a format
  only when `## Packet` is its last section, holding one line, and that line is the whole of the
  writer's sentence, "Format <format>. Built by Tervin from Thread <id> at <time>.". Test:
  `a_packet_names_its_format_only_in_its_last_section_in_the_writers_words`. An exact final
  section in the writer's words is still read as its format: that is K2b, declined. One
  consequence for round 1's input: `Format tervin.handoff/2` and a U+2028 comment is no longer
  "a format this Tervin does not read", which **Not included** would say, but no format at all, the
  same as a bare `## Packet` in an agent's own words.
- **P2, other words inside the hash line's brackets**: `hash_line_producer` matches the line
  `from_stint` writes and nothing looser: `Handed over by Stint (stint.handoff/1, task T-<4 or more
  digits>, hash sha256:<64 lowercase hex>): <verdict>.` Test: `a_bare_handed_over_by_line_shows_no_hash`,
  with round 2's input.
- **P3, two assertions on the old wording**: `a_stint_packet_is_shown_as_stints_and_its_refusals_keep_their_gate`
  and `text_inside_a_refusal_cannot_attribute_it_on_a_later_hop` now mark their packets, as the host
  marks every packet it sends, and assert the action and the reason read back apart.

## After round 3 (Codex, NO-GO; `review-round3.md`): the last round, and what landed

Round 3 found every round 2 finding CLOSED and every round 1 finding still closed, and two open:

- **P1, a final `## Packet` footer with a sentence after its time** ("… at 2026-11-19T00:00:00Z.
  Example only.") still names format 3, and in format 3 that changes the fields an unattributed
  refusal line is read into.
- **P2, an indented hash line**: `section` trims its body, so `    Handed over by Stint (…): packet
  hash verified.` reaches `hash_line_producer` as the writer's line, and **Not included** says a
  hash was shown.

There is no round 4. The owner's rule decides each: take a change out rather than add mechanism,
keep what closes a finding and opens none, and put what is still open on the issue with its input.

- **Taken out: item 4 and #237's second item** (format 3, the marker ", its packet said", and the
  placeholder origin read as nobody, which rested on format 3 to tell a name that spells it apart).
  `PACKET_FORMAT` is `tervin.handoff/2` again, `Refusal::line`, `refusal_text`, `refusal_markers`
  and the carried-from read are HEAD's, `docs/AGENTS.md` says what it said, and the three tests for
  them are gone. Round 3's P1 needs format 3 to change anything, so it goes with it. K2d, #237's
  second item, the placeholder origin and that P1 are on #239 and #237 with their inputs.
- **Kept, and said: item 3's hash line.** It closes round 3's two earlier inputs and opens nothing;
  HEAD named a hash for any line that began "Handed over by". The indented variant (P2) is a case
  HEAD has too, and it is on #239.
- **Kept, both closed: items 1 and 2, the readers at `\n` (worked_on_by, packet_format, is_briefing,
  another tool's heading names), the last-section format rule, a reason read exactly after `": "`,
  and #237's one-line fields.** The last-section rule names format 2 only in the writer's words, a
  narrowing of what HEAD accepted; round 3's P1 input naming format 2 would decode a ⏎ in its
  refusals, which is K2b, declined in `specs/028-handoff-packet/redesign.md`.
