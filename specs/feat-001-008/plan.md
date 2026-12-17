# feat-001-008: spec 001's open tasks (and 008's, none buildable)

Protected surfaces this branch changes, each built test-first:

1. **IPC** (`tervin-app`): two new commands, `speckit_issues` (read: lists the repository's
   issues and labels through the person's `gh`, records found issue numbers and states on the
   board, composes issues for the rest; sends nothing) and `speckit_issues_create` (write: one
   `gh issue create` per issue shown, refused with nothing sent where a fresh read composes
   anything other than what was shown, or the project is not the one the window was drawn for).
   Each create passes `work::permit` (Rules, as the person's own command) and is a Run
   (`pull_request::recorded_write`, extracted unchanged from `PullRequests::write`).
   `TaskCard` gains `issue`. (001 T015, T016)
2. **Board schema** (`tervin-work`): step 11, a `task_issues` table (task, number, url, closed),
   created in the batch and as an `UPGRADES` entry. (001 T015)
3. **The agent boundary**: `attempt_launch` adds `SPECIFY_FEATURE_DIRECTORY` (absolute, in the
   launch checkout, only where `specs/<feature>` opens with no link followed) and
   `SPECIFY_FEATURE_NO_PERSIST=1` to a Task launch's environment when the Task was imported from
   a spec-kit feature; not for a container launch, not where the profile sets a
   `SPECIFY_FEATURE_*` variable. (001 T028; closes review round 2's B5 by naming the directory
   absolutely, which spec-kit uses as it is.)

Review: one read-only Codex review of the built diff, recorded in `review-round1.md`.
