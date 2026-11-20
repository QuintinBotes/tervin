# Round 2: Codex on the change (code review)

Run 2026-11-20 against `fix-misc-issues` at `6ba77dfd` with the change uncommitted in the
worktree, with `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high`
(codex-cli 0.169.0) and the brief `docs/superpowers/plans/2026-11-20-misc-issues-brief-round2.txt`.
The verdict below is the run's final message (`-o`), verbatim. What was done with each finding is
in `plan.md`, "After round 2".

```
Read-only source review. I traced the writer, reader and test assertions. I changed no files and ran no test suite.

Round 1 findings

- Item 2, NEL — CLOSED (P1). The earlier refusal reads back as action = " echo x \u0085", including its trailing space and NEL.
- Item 3, hash line — CLOSED (P2) for both original inputs. Neither the bare "Handed over by Stint" line nor the hash line followed by "\u2028Example only." generates a hash omission. A malformed-line variant remains below.
- Item 4, format 2 backslash — CLOSED (P1). The action reads back as "printf '%s' '\\its packet said'".
- Item 4, format 2 delimiter — CLOSED (P1). The action reads back as "echo x, its packet said: denied" and reason = null.
- worked_on_by — CLOSED (P1). The round 1 input reads carried_from = "Codex". A line terminator inside the extracted name causes the reader to reject the name.
- packet_format — CLOSED (P1). The round 1 input reads action = "echo a\u23ceb" and reports an unknown format.
- is_briefing — CLOSED (P1). The opening that names Stint after two U+2028s is kept as the task, with no refusals lifted.
- Not included producer name — CLOSED (P1). The multiline producer name is rejected and the forged bullet is absent.
- Placeholder origin — CLOSED (P1) for the original unnamed input. carried_from stays null across hops. The fix introduces a collision with a literal name.

Findings in the change

P1 — A literal Stint origin becomes unnamed. Set a Stint refusal to {"action":"echo x","by":"unattributed","carriedFrom":"an agent the packet did not name"}. The marked briefing writes "- echo x (carried from an earlier handoff; it happened to an agent the packet did not name)". The next hop reads carried_from = null instead of the supplied string. The writer uses the same spelling for a literal name and the placeholder, and the reader maps both to null. handoff.rs:279, 2403.

P1 — A non-final example can activate format 3 and change refusal fields. Input "You are picking up work in progress.\n\n## Where it got to\n\nWorked on by Codex. It finished.\n\n## Refused actions\n\n- echo x, its packet said: denied\n\n## Packet\n\nFormat tervin.handoff/3. Example only.\n\n## What it said last\n\nDone.\n". HEAD keeps action = "echo x, its packet said: denied" and reason = null. The change selects format 3 and reads action = "echo x" and reason = "denied". The reader accepts an interior section and stops validating the format line at the first ". ". This input has neither a final Packet section nor a writer-produced footer. handoff.rs:1113, 2346.

P2 — The new hash check accepts malformed metadata. Input "You are picking up work in progress.\n\n## Where it got to\n\nHanded over by Stint (example only\u2028not a packet, hash sha256:0000000000000000000000000000000000000000000000000000000000000000): packet hash verified.\nWorked on by Codex. It finished.\n". The next briefing writes "- what the earlier briefing showed as Stint's: its hash and whether it matched. None of it came across the handoff before this one". The check validates the digest and verdict and rejects line terminators in the producer name. It accepts arbitrary metadata before the digest, including the U+2028 in this input. handoff.rs:2216.

P3 — Two existing assertions still expect the old refusal wording. The git-push fixture now writes "- git push --force, its packet said: refused by Stint rules: force pushes are never allowed (carried from an earlier handoff; it happened to muse-code)". The deploy fixture reads back action = "deploy, its packet said: refused by Stint rules: blocked here, stopped by Tervin Rules: policy". Both assertions omit the new marker and fail by inspection. handoff.rs:4747, 4983.

For correctly marked format 3 output, the writer escapes literal markers in free text. After removing the carried-origin suffix, parse_refusal checks gate phrases first, then splits at the first unescaped ", its packet said" only if it is immediately followed by ": ". A first occurrence without that separator leaves the action whole, even if a later occurrence has it. Format 2 neither splits at the new marker nor unescapes it. Reasons after the exact separator preserve their whitespace, including an empty string. Refusal bullets are read without trimming their action text. The folding paths keep each plan step, file, command, test line, problem and Not included entry on one line.

NO-GO
```
