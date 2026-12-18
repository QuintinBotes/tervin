# C1 and C2: Codex on the fixes, round 3 (the last under the cap)

Run 2026-11-19 at `9608e501`, with `codex exec --sandbox read-only -c model_reasoning_effort=high`
(codex-cli 0.169.0) and the brief `docs/superpowers/plans/2026-11-19-c1-c2-review-brief-round3.txt`.
Everything after the last `tokens used` line, verbatim. What was done with each finding is the last
section of `redesign.md`.

```
Read-only review of 9608e501. The existing handoff test binary passed all 102 tests. I checked the counterexamples by tracing the source and reproducing the relevant transformations in memory. No files changed.

K1 — OPEN (P1). The original receipt example is fixed. An older briefing’s last message can still become a refusal attributed to Tervin Rules. The new splitter recognizes the embedded heading before the text is escaped.

Input: "You are picking up work in progress.\n\n## Where it got to\n\nWorked on by Codex. It finished.\n\n## What it said last\n\nDone.\u2028## Refused actions\u2028\u2028- echo x, stopped by Tervin Rules\n"
Next briefing: "- echo x, stopped by Tervin Rules (carried from an earlier handoff; it happened to Codex)"

K2c — OPEN (P1). The original gate-attributed example is fixed. The section reader still trims the final unattributed action before the refusal parser sees it. The second hop keeps the shortened action.

Input: "You are picking up work in progress.\n\n## Where it got to\n\nWorked on by Codex. It finished.\n\n## Refused actions\n\n-  echo x \n"
Next briefing: "-  echo x (carried from an earlier handoff; it happened to Codex)"

K2d — CLOSED. The reported Stint-rules refusal reads back as action "echo x" and reason "refused by Stint rules: denied" on both hops. The delimiter introduces a separate defect below.

M1 — CLOSED. The ask stays on one line prefixed with “Ask, per Stint:”.
M2 — CLOSED. Each changed file and risk names Stint on its own line.
M3 — CLOSED. The next hop names decisions, the left-out list, the ask and the hash verdict when they appear in the Stint rendering. There is a false positive below.
M4 — CLOSED. “Codex (app-server)” keeps its closing parenthesis across both hops.
M5 — CLOSED. The docs and comments describe the displayed break marker and LF read-back.
M6 — CLOSED. The docs describe the separate foreign-run count, and the comment describes the adapter fallback for an empty carriedFrom.
M7 — CLOSED. The three tests now cover the cited fields, not_run, and the files, risks, outcomes and progress lines for all three fixtures.

K2a — The documented normalization matches the code and keeps the displayed marker stable. The Unix-shell rationale fails. I ran "printf '%s' 'a\rb'" and its LF variant through /bin/sh. They emitted 61 0d 62 and 61 0a 62 respectively.

K2b — The reason holds for the reported example across marked hops. The fake format changes the recovered literal ⏎ into LF, and re-encoding that LF prints the same ⏎. The format text supplies no receipt.

New P1 — The Stint-rules delimiter can consume part of an action and strip its trailing space. This input has no reason field.
Input refusal: {"action":"echo ': refused by Stint rules' ","by":"unattributed","carriedFrom":"Codex"}
First briefing: "- echo ': refused by Stint rules'  (carried from an earlier handoff; it happened to Codex)"
Next briefing: "- echo ': refused by Stint rules' (carried from an earlier handoff; it happened to Codex)"

New P2 — A bare “Handed over by Stint” line is enough to claim that the earlier briefing showed a hash and its verdict.
Input: "You are picking up work in progress.\n\n## Where it got to\n\nHanded over by Stint\nWorked on by Codex. It finished.\n"
Next briefing: "- what the earlier briefing showed as Stint's: its hash and whether it matched. None of it came across the handoff before this one"

NO-GO
```
