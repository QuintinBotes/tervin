# feat-small-remainders: the protected part

Two existing read commands in `tervin-app` each gain one field. No command, argument, refusal,
event, schema change, rule, approval or audit row is added.

## `agents_overview` gains `routing` (#97, spec 002 T025)

`{ rules, off, default_runtime, problem }`. The count and the default are of the
`AppState::profiles` snapshot the command already takes, which is what routes; `problem` is
`ProfileConfig::read`'s own sentence for the file on disk as the command runs. Both are one answer,
which is what N5 (spec 002 plan.md) found missing: a count can no longer stand beside a refused
file without the refusal. No file at all is not a problem when no rule is loaded from one, as at a
first launch; a file gone while its rules are in force is.

Settings' row asks for its own answer on mount, when the store's overview changes, and every two
seconds while it is drawn. As first built it listened to `config://reloaded` instead; the review
showed three changes that send no event (a deleted file, a save in another window, a file restored
to what it was). The command writes nothing.

## `workspace_dir` gains `policy` (#101, spec 006 T022)

`null` when there is no `.tervin/policy.yaml`, else `{ rules, allows, problem }`, from the same read
and parse Settings and the engine use (`project_rules::read_now`). It reads only: `rules_project`
puts rules in force and writes audit rows, so the listing does not call it.

It is a field of its own and not an entry or a problem, because entries and problems are what
"Enable for this project" covers and the shared digest fingerprints. `policy.yaml` is in neither:
its denies and asks need no answer, and its allows need the approval of its bytes in Settings. So
the row draws no enabled tag and the consent sentence does not count it. `Member::Policy` stays out
of `discover`, and nobody's stored consent goes stale.
