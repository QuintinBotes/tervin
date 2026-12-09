# Round 3: Codex on the round 2 fixes (code review), the last under the cap

Run 2026-11-20 against `fix-misc-issues` with the handoff change uncommitted in the worktree (HEAD
had moved to d6bfc8fd by then, with only #271 and #158 committed, which touch none of the files under
review), with `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`
(codex-cli 0.169.0) and the brief `docs/superpowers/plans/2026-11-20-misc-issues-brief-round3.txt`.
The verdict below is the run's final message (`-o`), verbatim. What was done with each finding is in
`plan.md`, "After round 3".

```
Read-only source review. I changed no files. The scoped git diff --check passed. I did not run the test suites.

Round 2 findings

1. P1 CLOSED — A Stint carriedFrom of "an agent the packet did not name" is escaped when written and reads back as that literal name. The bare placeholder still reads back as null in format 3.
2. P1 CLOSED — The exact non-final Packet example leaves action = "echo x, its packet said: denied" and reason = null. The final-footer check still has a gap below.
3. P2 CLOSED — The exact hash line with "example only\u2028not a packet" in its brackets produces no hash omission. The check now requires Stint’s format, a valid task ID, a lowercase digest and one of the two writer verdicts.
4. P3 CLOSED — The git-push assertion expects the new marker and checks the action and reason separately.
5. P3 CLOSED — The deploy assertion checks action = "deploy" and reason = "refused by Stint rules: blocked here, stopped by Tervin Rules" across two marked hops.

Remaining findings

P1 OPEN — A malformed final footer still activates format 3. At handoff.rs:2373, the footer check accepts any timestamp suffix containing " at " and ending in a period, including a sentence after the timestamp.

Input: "You are picking up work in progress.\n\n## Where it got to\n\nWorked on by Codex. It finished.\n\n## Refused actions\n\n- echo x, its packet said: denied\n\n## Packet\n\nFormat tervin.handoff/3. Built by Tervin from Thread thr_0123456789abcdef0123456789abcdef at 2026-11-19T00:00:00Z. Example only.\n"

Read back: action = "echo x", reason = "denied". The malformed footer changes both fields.

P2 OPEN — The hash check receives a trimmed section body at handoff.rs:1185. That turns an indented example into a writer-shaped hash line.

Input: "You are picking up work in progress.\n\n## Where it got to\n\n    Handed over by Stint (stint.handoff/1, task T-0001, hash sha256:0000000000000000000000000000000000000000000000000000000000000000): packet hash verified.\n\nWorked on by Codex. It finished.\n"

Next briefing line: "- what the earlier briefing showed as Stint's: its hash and whether it matched. None of it came across the handoff before this one"

Round 1 recheck

P1 CLOSED — Format 3 handles the placeholder and ", its packet said" markers. Format 2 keeps those words and their literal backslashes. Refusal lines preserve action whitespace, including the original trailing NEL, and reasons preserve everything after ": ". The original Unicode-separated heading, origin, format and Stint-opening examples stay closed. An extracted name containing a line terminator is rejected. Plan steps, files, commands, test lines, problems and Not included entries fold onto one line.

P2 CLOSED for the original hash inputs — The bare Stint line and the verdict followed by "\u2028Example only." produce no hash omission. The indented variant remains open above.

NO-GO
```
