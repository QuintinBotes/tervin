# fix-saves-3 plan

Protected surface: the IPC commands `git_diff`, `git_apply_hunks`, `review_deletions` (which paths they may touch) and `notebook_save`, `spec_save` (a new refusal).

## #672 Review outside the project
- `review_dir`: a directory confined into a Thread's worktree that lies above the Thread's `cwd` is narrowed to `cwd`; one beside it is refused `outside_project`. All three Review commands go through it (`review_root`), so diff, hunk apply and deletion analysis share one scope.
- `GitService::diff_untracked` refuses a path with a link among its parent directories (`ls-files` never lists one, so only a by-name request meets it).

## #673 Saves with nothing to compare
- `write_beside` takes `Expected::{Anything, Absent, Text}`. `Absent` refuses `already_exists` when a file has the name, and renames with `RENAME_EXCL` / `RENAME_NOREPLACE` so a file made after that look is not replaced.
- `notebook_save` with no `expected` (a new notebook) is `Absent`.
- `spec_save` with no `expected` (the editor read no text) is `Absent`, checked before the approval is withdrawn; an absent file is still restored by saving.
- `save_spec_text` (no window, tests) keeps `Anything`.
