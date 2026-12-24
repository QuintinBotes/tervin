# Spec 032 design review: ipc, round 2

Run on 2026-11-19 by the wave-4 032 session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-032-review-brief-ipc-round2.txt` (codex-cli 0.169.0; 84,404 tokens) against `b07304cc` on wave-4-032-decisions (plan at that commit; code at its base `9ca8a96a`). The final answer is recorded below unedited.

```
I reviewed Part I at `b07304cc` on `wave-4-032-decisions` against the code at `9ca8a96a`. This was a static review. I ran no tests and changed no files.

### Q1 — OPEN

The table closes the original occurrence-redirection case by giving the window one question per text. It also closes the original file-read-as-change case, the unseen-question count for a single file answer, the lock-free mixed count between cooperating hosts, the two launch-preview findings in Part I, and the original toast and timestamp cases when the file still carries its resolution. Part I’s success reply closes the original post-commit error if the reread handles both forms of failure. The schema dispositions close the step collision under the stated shared-board restriction, remove the backfill ambiguity, scope approval invalidation to `decision.spec_id`, distinguish an ID collision, and defer the unused columns. [Round 1 dispositions](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:335)

- **P2 — The legacy-window cutover still permits a second answer.** Window A stays open on the old build with `q` unanswered. Window B upgrades the board, answers `q` with “Yes,” then approves the Spec. A submits “No” from its stale view. Its existing handle checks only that `q` exists, clears B’s approval, and writes “No” to the old column. A sees “No” as the answer. B still sees “Yes” because the decision wins. Reading the old column covers the old-writer-first order only. [Legacy Resolve](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:2677) · [Answer precedence](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:294)
- **P2 — The IPC contract still describes the old behavior.** Resolve `q`, then have an editor remove its file before the reread. Part I requires `spec: null` and `reread_problem`. The contract requires `spec` and `still_open`, and T016 tells the UI to read `still_open`. A caller following that contract lacks the promised count and cannot render the failure reason. The contract also omits `spec_unreadable` and still makes the card count numeric. T013 and T010 still direct the launch-list and Approve-toast behavior that Part I removes. [IPC contract](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/contracts/ipc.md:10) · [US1 implementation tasks](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/tasks.md:60)

### Q2 — OPEN

For the new window path, passing the drawn row’s ID and digest binds Resolve to that exact text in its owning Spec. Editing the text or moving it to another Spec defeats the check. Two supported inputs still defeat the answered-state check.

- **P1 — An answer on a legacy duplicate is ignored.** On the old build, save two new `- Keep the cache?` bullets in one call. The save response can mint `q1` and `q2` from the same initial row list. Answer `q2` with “Yes.” After upgrade, the file still contains the text, but Part I chooses `q1`, sees it as open, and accepts “No” into the decision record for the same logical question. The unique index sees only the new decision’s question ID. [Legacy minting](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:2203) · [Round 2 row selection](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:294)
- **P2 — A blank file line can refuse a first answer.** With no prior answer, put `resolution:` beneath `- Keep the cache?`. The parser returns `Some("")`. The view draws an empty “Resolved:” label, and a Resolve from a window that drew the question before the blank line was added gets `already_decided`. The file supplied no answer text. [Parser](/Users/quintinbotes/Projects/tervin-w4-032/crates/block-engine/src/spec_file.rs:359) · [Question renderer](/Users/quintinbotes/Projects/tervin-w4-032/ui/src/surfaces/specs/SpecFiles.tsx:469)

### Q3 — CLOSED

Part I item 1’s refusal paths mint no question row, remove no approval, and insert no decision. The preflight builds the list without minting, and the transaction rolls back an insert if the approval update fails. The lock can create its empty sidecar on first acquisition. [Resolve preflight](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:265) · [Store transaction](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:231) · [Lock acquisition](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:333)

### Q4 — OPEN

The three host calculations agree on the question count for the same readable snapshot. An unreadable snapshot yields unknown counts and a blocking file finding. I found no lock cycle in the listed callers when they acquire the lock once per call.

- **P2 — The new lock can visibly stall an unrelated Board.** Hold a write transaction on the shared SQLite board through a second connection. In window A, approve a readable Spec with no open questions. A takes `spec_operation` and can spend five seconds waiting to write the approval. During that wait, open the Board for another project in window B. Its `task_list` waits behind A on the board-wide `flock`, even though the SQLite read could proceed under WAL. The `flock` itself has no timeout. [Spec lock](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:376) · [Approval write](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:2619) · [SQLite timeout](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-work/src/store.rs:677)
- **P2 — Validate can display conflicting counts in one window.** A opens a Spec with one question. B resolves it. A clicks Validate. The host returns zero question blockers, but the hook replaces only the findings. A still shows one open question and its Resolve input, which now refuses the answer. A fresh card read reports zero. [Validate handler](/Users/quintinbotes/Projects/tervin-w4-032/ui/src/surfaces/specs/useSpecs.ts:451)

### Q5 — OPEN

**P2 — Identical text can carry conflicting file answers.** Put two `- Keep the cache?` bullets in a fresh Spec, one with `resolution: Yes` and one with `resolution: No`. The parser attaches each answer to its own occurrence. Part I specifies a single displayed row and a single file answer, with no conflict rule. Keeping either answer hides the other, and the shared list gives `approve_spec` zero question blockers despite the conflict. Plain duplicate bullets can share one row. Their answers also need to be reconciled. [File parser](/Users/quintinbotes/Projects/tervin-w4-032/crates/block-engine/src/spec_file.rs:359) · [Approval checks](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:2572)

### Q6 — OPEN

- **P2 — The reread can succeed as a call while failing to read the file.** Delete `cache.md` after the decision commits and before the reread. `read_spec_locked` returns `Ok(SpecDetail)` with `read_problem`, and the planned count is `None`. The reply must treat this as the unknown-count case. Handling `Err` alone leaves the toast without an observed count. [Detail read](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:2347) · [Toast](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:323)
- **P2 — The refusal can claim a decision time that was never observed.** On the old build, open a Spec with `resolution: Yes` at 10:42, then remove that line. The legacy row still holds “Yes” and the mint time. A stale window submitting an answer can now get “Decided at 10:42” even though Tervin only observed the file line at that time. The same sentence tells the person to write the question again, but deleting and re-adding identical text keeps the same question and answer. [Legacy mint timestamp](/Users/quintinbotes/Projects/tervin-w4-032/crates/tervin-app/src/work.rs:2221) · [Refusal wording](/Users/quintinbotes/Projects/tervin-w4-032/specs/032-decisions/plan.md:284)

**NO-GO for Part I** — legacy cutover and duplicate answers, stale IPC contract, blank and conflicting file resolutions, Board stalls and stale validation counts, and unsupported reread and refusal claims.
```
