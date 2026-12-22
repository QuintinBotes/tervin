# fix-consent-444-493: plan

Base: `origin/v3-p4-models` (f1212bcb). Protected surfaces: the `block-engine` SQLite schema, the IPC
command `workspace_dir_consent` and its listing, and what a project trigger's match may carry out.
One Codex review of the built diff.

## #493: a revision for each project's answer

- `consent_revisions (key, revision)` in the workspace database, beside `kv`, moved by three triggers on
  `kv` for every `workspace_dir.consent*` key. By the database, as `runs_move_head` is, so a Tervin
  older than this one, which knows nothing of it, moves it too. It is never lowered or deleted. No
  schema step: a new table and new triggers are `CREATE ... IF NOT EXISTS`, and a schema-4 build that
  never heard of them reads and writes the file correctly.
- The row itself is still deleted by a withdrawal: an older Tervin's grant relies on that
  (fix-triggers-2 round 1, fix-security-8 finding 3).
- `Store::consent_read`: the answer and its revision in one statement, so a listing cannot pair one
  answer with another's revision (fix-triggers-2 round 3, finding 2). A row that is not text reads as no
  answer, with its revision (finding 1 of the same).
- `Store::consent_grant`: one statement, written only where the revision is still the listing's.
- `Store::consent_withdraw`: always moves the revision, also where nothing was stored, and compares
  nothing: it is never refused for being stale.
- `WorkspaceDirectory::answer_seen` and the command's `seen` become `revision`, through the UI.

## #444: a trigger runs only from the files that were approved

The dispatch check is already in (`AppState::match_answer`, #471): the answer has to cover the digest
the set in force was read at. What was left, by the coordinator's decisions:

- **Its own reason.** `TriggerConsent::OtherFiles`: the files on disk are approved and the set in force
  was read from others. In the match event, the notice and Settings.
- **It keeps its pane.** A match withheld as `stale` or `other_files` that asked to run a command holds
  its pane until its Block finishes, as the command would have, so no other trigger runs in its place.
  The notice says so, and so does the one for a trigger it held out. `unasked` holds nothing: there is
  no trigger that was consented to, and a clone nobody enabled must not stop the user's own triggers.
  Nor does `stale` where the set in force was never the approved one (a pull, then a relaunch): the
  host says which in `keepsPane`. A pane held out is said once for each Block.
- **It recovers by itself.** The thread that follows the stored triggers every two seconds also loads
  the project's again when the answer covers the files on disk and not the set in force. A match
  waiting from the old set is then refused, as after an answer given in this window.
- **Settings follows.** The panel reads the project's half again every two seconds while it is open.
