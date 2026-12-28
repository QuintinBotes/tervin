# Stage all stages only what is listed (#1041)

Two faults that were there before #931, found by its review.

1. `GitService::stage` and `unstage` pass file names as Git pathspecs. They run with
   `GIT_LITERAL_PATHSPECS=1` from now on, so a name is one file. A folder's name still means what is in it.
2. `git_stage` and `git_unstage` run in whichever project is open when they arrive. Each takes `drawn`, the `root` of
   the status the window listed, and refuses with `another_project` where the open project's repository is another one.
   `drawn` is only compared. It never chooses where Git runs, so a window cannot name a repository to write to.

Not in this change: staging in a Task's worktree, and the moment between the check and Git's own run (the repository is
fixed by then, so a project opened in between changes nothing).

## Review

One read-only review by Codex: **NO-GO**. Nobody has reviewed the fixes since.

| Finding | From | What was done |
|---|---|---|
| Inherited `GIT_GLOB_PATHSPECS` or `GIT_ICASE_PATHSPECS` makes Git refuse | this change | Fixed: cleared. `a_name_is_one_file_whatever_pathspec_settings_the_shell_had` |
| A deleted file whose name a folder took stages that folder | older | Fixed. `a_deleted_file_is_staged_without_the_folder_that_took_its_name` |
| Unstage all leaves half a rename staged | older | Fixed in the panel, with a test |
| Another repository put at the same path since it was drawn is not told apart | older | Not fixed |
| A file that became a conflict since it was drawn is staged as resolved | older | Not fixed |
| Unstage all fails before the first commit | older | Not fixed. It says so and changes nothing |
| A repository folder whose name ends in a line break; names that are not UTF-8 | older | Not fixed |
