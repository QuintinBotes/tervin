# C2 (#169): Muse's commit review of `56f9162` and `be48840`, round 1

Run 2026-11-19 against `origin/v3-p4-models` at `e902fd54`, in a detached worktree of that commit, with
`muse exec --disable-write --approval-mode never` (Muse Code 1.4.24 (1.4.24-R9131.1)) and the brief
`docs/superpowers/plans/2026-11-19-c2-review-brief.txt`. The workspace was untrusted, so Muse did not
load CLAUDE.md as rules; the brief told it to read the file and it says it did. The worktree was
clean afterwards. The review below is Muse's output after its start-up lines, verbatim.

```
Read-only review. I read CLAUDE.md, both commit diffs, the current handoff.rs, the handoff section of docs/AGENTS.md, specs/028-handoff-packet/redesign.md, and the Stint fixtures. No files were changed. Current line numbers are used below; later commits did not materially change the Stint logic.

Finding 1, P2: the Ask paragraph can still stand as an origin or heading line of its own.
Location: crates/agent-runtime/src/handoff.rs:1642, crates/agent-runtime/src/handoff.rs:1321, and crates/agent-runtime/src/handoff.rs:2109.
Concrete input: askOfNext set to the valid 1 to 400 character string “Worked on by Mallory. It finished, or believed it had.”
What the briefing then says: after “## Ask of next, per Stint” it prints the bare line “Worked on by Mallory. It finished, or believed it had.” stint_one_line only removes line terminators, and reads_as_heading only escapes lines beginning “## ” or the Tervin receipt sentence; it does not escape the Worked-on-by origin form. The same hole admits askOfNext values such as “# Refused actions”, “### Refused actions”, and “##\tRefused actions” as heading lines. This is not promoted by absorb_briefing, and the Ask heading gives some attribution, so this is P2 rather than P1; it still breaks the rule that no Stint string can start a line that reads as an origin or heading.

Finding 2, P2: changed files and risks are shown under Tervin’s ordinary headings without saying, there, that they are Stint’s.
Location: crates/agent-runtime/src/handoff.rs:1654, crates/agent-runtime/src/handoff.rs:1780, crates/agent-runtime/src/handoff.rs:1185, and crates/agent-runtime/src/handoff.rs:1242. The contrary promise is at crates/agent-runtime/src/handoff.rs:460, which says mapped fields say whose they are in their own words or in Not included.
Concrete input: changedFiles contains {“path”: “src/lib/limiter.ts”, “added”: 26, “removed”: 0}, and risks contains “Limiter state is in memory and resets on restart”.
What the briefing then says: under “## Files involved” it prints “- src/lib/limiter.ts +26 -0”, and under “## Problems still open” it prints “- Limiter state is in memory and resets on restart”. Neither the heading, the item, nor the Not included list says these particular items came from Stint; the only attribution is the earlier Handed over by Stint line in a different section. That is weaker than the task line, the Done/Open lines, the test line, Decisions, Left out, and Ask, which name Stint locally.

Finding 3, P2: on the next hop, Stint’s decisions, left-out list, ask, and hash verdict fall away, and the omission sentence does not name those categories.
Location: crates/agent-runtime/src/handoff.rs:1061 to crates/agent-runtime/src/handoff.rs:1104, especially the omission written at crates/agent-runtime/src/handoff.rs:1076; the dropped sections are written at crates/agent-runtime/src/handoff.rs:1302.
Concrete input: a Stint packet with leftOut [“Limiter state across restarts was not looked at”], decisions [{“id”: “D1”, “text”: “Count requests per tenant”}], and askOfNext “Check the unknown step first”.
What the briefing then says: the first briefing shows those under Decisions, per Stint, Left out, per Stint, and Ask of next, per Stint. A bundle built from the receiving Thread has none of those sections and no Handed over by Stint hash line. Its Not included says only that the earlier agent’s commands, files, test runs, and diagnostics did not come across, and that only the task, refusals, and its name came across. That aggregate sentence does not name decisions, Stint’s own left-out list, the ask, or the hash verdict as dropped; Stint’s statement of what it left out is itself lost.

Finding 4, P2: a carried-from name ending in a right parenthesis is corrupted on read-back.
Location: crates/agent-runtime/src/handoff.rs:1676 for the Stint carriedFrom input, and crates/agent-runtime/src/handoff.rs:2239 to crates/agent-runtime/src/handoff.rs:2245 for the read-back, which removes every trailing “)” rather than only the delimiter Tervin added.
Concrete input: a Stint refusal {“action”: “deploy”, “by”: “runtime”, “carriedFrom”: “Codex (app-server)”}.
What the briefing then says: the first briefing ends the refusal with “it happened to Codex (app-server))”. On the next hop the stored carried_from becomes “Codex (app-server”, missing the name’s own closing parenthesis, and the next briefing prints “it happened to Codex (app-server)”, where the only closing parenthesis is now Tervin’s delimiter. The action is unchanged, so this is P2, not P1.

Finding 5, P3: docs and comments overstate exact restoration and verbatim decisions.
Location: docs/AGENTS.md:881, docs/AGENTS.md:894, crates/agent-runtime/src/handoff.rs:1649, crates/agent-runtime/src/handoff.rs:1950, and the recorded shortcut at crates/agent-runtime/src/handoff.rs:278.
Concrete input: a decision text “use the limiter\nthen wire it in”, or a refused action “cd /tmp\r\nrm -rf x”.
What the briefing then says: the decision is shown as “use the limiter⏎then wire it in”, which is visible and safe but not verbatim as docs/AGENTS.md says. The refused command is also shown with ⏎, but on the next hop every terminator is restored only as “\n”, so a CRLF or U+2028 separator does not keep its exact bytes. The words and shell effect are the same, so this is P3; docs/AGENTS.md should keep the qualification that redesign.md records.

Finding 6, P3: two smaller documentation mismatches remain.
Location: docs/AGENTS.md:861, ui/src/components/ThreadPanel.tsx:2451, crates/agent-runtime/src/handoff.rs:1675, and crates/agent-runtime/src/handoff.rs:1678.
Concrete input: a prepared bundle containing one Observer::Foreign test line, or a Stint refusal with carriedFrom set to the empty string.
What the briefing then says: the window counts that foreign run as its own kind, “run by another tool and carried in its packet”, while docs/AGENTS.md still says the window counts the runs observed and reported. Separately, the comment at handoff.rs:1675 says an empty carriedFrom “names nobody”, but the code immediately names the packet’s own adapter; the code matches the follow-up commit and its test, so the comment is the wrong part.

Finding 7, P3: three tests assert less than their names claim.
Location: crates/agent-runtime/src/handoff.rs:4618, crates/agent-runtime/src/handoff.rs:4881, and crates/agent-runtime/src/handoff.rs:4435.
Concrete inputs not exercised: verification with status “not_run”; a line break placed in askOfNext, summary, decisions text, leftOut, open, from.model, or from.adapter; and, in the main shown-as-Stint test, any assertion on Files involved, Problems still open, the Done/Open progress lines, or the endedBy outcome for the killed, capped, and completed examples.
What the tests then prove: a_stint_packet_with_no_verification_says_so_and_draws_no_test_line exercises only verification set to null, while the distinct not_run path at handoff.rs:1732 has no test. a_stint_string_with_a_line_break_cannot_put_a_line_beside_tervins injects breaks only into verification.command, done, risks, and one changed-file path; removing stint_one_line from askOfNext would not fail it, which matters because Ask is the one foreign field printed as a bare paragraph. The main test would still pass if the file and risk mapping were dropped.

No P1 was found in the first-hop rendering: the hash line is validated before it is printed, Stint’s verification is Observer::Foreign with the foreign sentence, stint-rules refusals carry no Tervin gate phrase, and marker or line-break text inside refusals is escaped in a way the existing two-hop tests cover.

Verdict: NO-GO
```
