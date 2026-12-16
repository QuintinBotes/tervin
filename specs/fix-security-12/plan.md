# fix-security-12: plan

Three findings of fix-security-11's merge review (specs/fix-security-11/review-merge.md).
Protected surfaces: the rules engine's evaluation (#631), project approvals (#629) and ctl's
submit (#630). One Codex review of the built diff (owner, 2026-12-10).

1. #629 `project_rules::meet` reads no database. The approval digests are kept in memory on
   `AppState`, read once at launch from `kv`, set by `answer` after its row is written, and
   resynced by `reload` from what it reads. `meet` reads the memory. An approval another
   process withdrew can still put an allow in force here; it decides nothing, because
   `vouches` reads the database when the allow would decide.
2. #630 ctl's immediate allow asks for the pane again after the audit row, as the held path
   does: a pane gone, moved or on another host is not sent to, with a `denied` row.
3. #631 `decide` reads the standing grants under the same rules guard as steps 1 and 2, so a
   grant read was published before any deny the evaluation did not see. Lock order rules R ->
   grants R; no path takes rules while holding grants or `Holds::waiting`.

Tests, each seen failing first: `ctl` `an_allowed_submit_is_not_sent_once_the_pane_moved_while_it_was_recorded`,
`policy` `a_deny_in_force_before_a_grant_wins_over_it_in_an_evaluation_already_running`,
`rules_edited_from_the_window` `meeting_a_projects_rules_waits_on_no_write_of_the_apps_own`.
