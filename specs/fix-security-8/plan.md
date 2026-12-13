# fix-security-8: plan

Base: `origin/fix-security-7` (c0bf67da). Protected surfaces touched: the rules engine's policy
(#520) and approvals (#521, the arbiter's rating), the audit (#502), project consent and the IPC
command `workspace_dir_consent` (#493). One Codex review of the whole diff at the end.

| Issue | Change |
|---|---|
| #520 1 | An allow rule covers no line with a segment whose words were guessed at (`unparsed`, a quote left open). |
| #520 2 | A Program rule that holds back (Deny, RequireApproval) matches the program in any ASCII case, in every reading of the line. An allow rule keeps the person's case. |
| #520 3 | An allow rule other than Exact covers no line holding a character Rust counts as white space and a shell does not split on (no-break space, `\r`, form feed, U+2003...): the segments lose it at their edges, and it is part of the next program's name. Falls through to the classifier, never a refusal. |
| #521 | Claude Code's `Read` and `NotebookRead` are rated from their kind (`Subject::File`, access `read`), as Muse's file requests are, not by their rendering read as a shell line. Writes are not changed: rated by kind, every write outside the project would ask, Claude Code's own plan files in `~/.claude/plans` included. |
| #504 1 | `short_path` drops every slash after the directory, so `/work//report.txt` reads `report.txt`, not `/report.txt`. Read is rated by kind (#521), so the text change moves no read's rating. |
| #502 | `evaluate_action` writes the `requested` row before the engine holds the request, so a person's answer always comes after it. |
| #493 | Each grant's row is its own (a random `answer` field). The listing carries the raw row it read (`answer_seen`), and a grant is one compare-and-set (`Store::kv_swap`) against it; where it fails, a grant of the same files already stored stands, and otherwise the grant is refused. A row that is not text counts as none, so an uncontested grant repairs it. A withdrawal still deletes the row (an older Tervin's grant relies on that, review round 1 finding 3), so a grant and a withdrawal both made since a listing that found nothing are not seen. |
| #575 | Settled: a denial goes out before its row by the owner's rule of 2026-12-10 (`recorder.rs`). The test now waits for the recorder. |

Not protected: #535 (a Thread trigger's cooldown also starts when the launch is asked for) and
#534 (a step takes no Block that started before the step was written).
