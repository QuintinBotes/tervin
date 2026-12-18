# Review gate: Knowledge and memory (T002)

The owner's rule of 2026-12-10 replaced a review before each `[REVIEW]` task with one independent
read-only Codex review of the built diff. Spec 014 was built in two passes on `feat-knowledge`, and
each pass had its one review. The full records, with Codex's answers, are:

- Round 1, the first pass (US3, US4, US1 without embeddings, US2, US5), 2026-12-13:
  [`specs/feat-knowledge/review-round1.md`](../feat-knowledge/review-round1.md), NO-GO.
- Round 2, the second pass (embeddings T006, T011 to T013, T016; transcripts T032, T033),
  2026-12-17: [`specs/feat-knowledge/review-round2.md`](../feat-knowledge/review-round2.md), NO-GO.

Every finding either pass introduced was fixed with a test; the commits and tests are in those files.
Both passes merged: #593 (first pass) and #738 (second pass, merge 2ba2325b, gate 66).

## What the brief asked to cover, and where it was answered

| Brief | Findings | Resolution |
|---|---|---|
| (a) `knowledge.sqlite3`, owned by `file-index`, its `user_version` steps, a newer file in an older build | R1 P1-12 (the file readable by other accounts); R2 P2-9 (a version 1 file read before its upgrade) | 0600 with its sidecars; `open_to_read` answers nothing below version 2. A newer file is refused (`a_fresh_file_is_created_at_user_version_two_and_a_newer_one_is_refused`, `file-index` `store.rs`). |
| (b) the `memory_notes` board step and `tervin mcp` as a second writer under `BEGIN IMMEDIATE` | R1 P2-1 (step 9 skips 7 and 8) | Read as asked: the brief assigned step 9 and the coordinator renumbers at the merge. The review found the immediate transaction holds for the pending limit and each decision. |
| (c) the eight commands and `LaunchPreview` listing the notes file | R1 P1-10, P2-5, P2-6, P2-8; R2 P1-4, P1-6, P2-13 | Fixed: the switch is `knowledge_settings_save`'s alone, and one change per press; never-indexed says so; forgotten Threads and switched-off transcripts are out of answers at once. |
| (d) `agent-runtime/src/local/embeddings.rs` as one `OUTBOUND` site; consent; nothing sent without it | R2 P1-1, P1-3, P1-7, P2-10, P2-11, P2-12 | Fixed: no proxy, the choice is read again at dispatch, errors name the origin only, no vector for changed text, no resend on the transcripts switch, SECURITY.md says the startup reindex asks. |
| (e) the new `append_run` call sites and the ledger header | none | `ledger.rs` now names every moment ("Twelve moments, and no others"). |
| (f) `tervin_memory_append` as the first write verb on `tervin mcp` | R1 P1-1, P1-2, P2-7 | Pre-existing, standing (below). |

## Standing, pre-existing

Posted on #109 with their inputs. Each rests on code from before spec 014:

- R1 P1-1: a Worktree-tier agent has same-user access to `board.sqlite3` and can change a decision.
- R1 P1-2: a held tool call's generic summary carries a proposal's text into `list-approvals` and a
  refusal row.
- R1 P1-4 (remainder): `replace_beside` with no expected bytes replaces unconditionally.
- R1 P1-8: `project_key` is lossy across non-UTF-8 roots.
- R1 P1-9: a project opened through a symlink retargeted during a run.
- R1 P1-11: an MCP search admitted before passages were switched off still answers.
- R1 P2-4: standalone `tervin mcp` in a subfolder files notes under the main worktree.
- R1 P2-7: a refused append writes no Ledger row; a failed append is not checked before answering.
- R2: events a retention sweep takes from a surviving Thread stay indexed until the next reindex.
