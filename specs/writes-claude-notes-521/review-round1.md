# Review, round 1

Codex, `gpt-6.3-astra`, high effort, read-only, of `bd3beab1`. Verdict: NO-GO, two P2 and four P3.
It was a static review. **It says it did not look for ways round the exception, and "cannot certify the
exhaustive destination-containment property" asked about in points 1 and 2 of the brief.** What holds
those is the tests, and the builder's own reading, which found the `HOME=` line below.

| Finding | Origin | Answer |
|---|---|---|
| P2. A profile with a `HOME` of its own: the adapter recognised a plan there, and `plan_save` refused it | introduced | Fixed. `plans_dir` answers as it did before the change. |
| P2. The same profile: `~` on a line is read as Tervin's home, not the process's | in the branch below | A launch that sets `HOME` has no exception, so no spelling goes through by a wrong reading. The reading of `~` itself is unchanged. |
| P3. `CLAUDE_CODE_PROJECT_DIR_NAME` can rename the project's folder | introduced | Written in the plan. Such a note asks. |
| P3. The arbiter's map of config folders keeps an entry after a Thread ends | introduced | Kept, with a comment: one path a Thread, in memory, as its launch terms are kept. A request may arrive as its Thread ends. |
| P3. Tests claim more than they observe | introduced | The launch test is renamed for what it checks. The arbiter's test asserts decisions through the helper that module's tests share, and writes no file; the report says so. |
| P3. "Do not ask" and "is read by later sessions" too absolute | introduced | Reworded in SECURITY.md and the plan. The note above `plans_directories` in `commands.rs`, which says a Thread does not record its profile, is older and left. |

Found while answering: `HOME=/tmp/h; echo x > ~/.claude/plans/a` was read as the person's own plans
folder and went through, though the shell writes in `/tmp/h`, which may hold a link to anywhere. A line
that sets `HOME` now has no exception (`everything_else_in_the_agents_own_folder_asks`).
