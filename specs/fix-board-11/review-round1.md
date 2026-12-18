# Review round 1 (#763), Codex gpt-6.3-astra, read-only, of the built diff

**P2 — An unreadable board can appear genuinely empty.** [work.rs:4851–4862](crates/tervin-app/src/work.rs#L4851)

Concrete input: a project with one unarchived task whose `task_gates.result` is `skipped`. The list returns `Ok([])`. [useBoard.ts:1107](ui/src/surfaces/board/useBoard.ts#L1107) treats that as an empty project, and [BoardSurface.tsx:224](ui/src/surfaces/board/BoardSurface.tsx#L224) displays “Nothing on the board yet.”

The warning is only in the log. Preserve the IPC type by returning `board_unreadable` when every matching card was skipped. Add a regression test for that case.

**P3 — The reordered reads change error precedence.** [work.rs:4637–4646](crates/tervin-app/src/work.rs#L4637)

For example, a card with `token_limit = 'bad'` and `task_gates.result = 'skipped'` previously failed on the SQLite type conversion. Now the gate error short-circuits the token read and the card is skipped. Moving `task` last is safe, but reordering the reads is not strictly behaviour-preserving. It also samples `gates_running` earlier. Keep the original read order using local variables.

**Other checks**

- The error discriminator is sound. The reachable `Unreadable` cases are unknown gate results and invalid `task_gates.ran_at` or `task_criteria.met_at` timestamps. SQLite and JSON errors propagate when encountered.
- `Store::tasks` remains strict. Worktree retirement and other decision-making callers are unaffected.
- Direct `card()` callers retain their error mapping. The UI’s Send back recheck fails closed when the card is missing.
- The regression test covers the mixed-board case and byte preservation well.

Read-only review. I did not run the Rust tests or edit files.

**NO-GO** until the false-empty case is handled.
## What was done

- P2 (all cards unreadable drawn as an empty board): fixed. list_tasks returns board_unreadable when it skipped a card and drew none. Test: a_board_whose_every_card_is_unreadable_is_refused_rather_than_drawn_empty (seen failing without the guard).
- P3 (read order changed): fixed. read_card reads in the original order before building the card.

## After merging origin/v3-p4-models (spec 046 and 032 landed)

- 046's `tasks_naming_unreadable` now leaves out an unreadable task row in `list_tasks`. The P2's false-empty board applies to that path too, so the same guard counts those rows: a board where no card could be drawn is refused. Test: a_board_whose_only_task_row_is_unreadable_is_refused_rather_than_drawn_empty (seen failing without it).
- 032's `card_counting` (Spec question counts) is kept; its Spec read stays a whole-list `board_unreadable` and only the card's own rows go through `read_card`.
