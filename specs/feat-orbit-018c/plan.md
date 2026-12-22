# Plan: Orbit's report in a Send back, the branch cut, and the override's tree (018 T031, 028 T043)

## 1. The report in the next launch (028 T043)

`orbit report` is read when Review draws an Orbit Task. The record beside the run
(`orbit/<run_id>.json` in Tervin's data directory) keeps that text; a Resume drops it, since the
candidate it names is replaced. `ContextBundle::from_orbit` (agent-runtime, which knows nothing of
`tervin-app`) turns the text into a foreign packet: each value of the report as JSON on one line under
`## Reported by orbit`, labelled "orbit (self-reported)", its checks as one test line by
`Observer::Foreign { tool: "orbit verify" }`. `fit` drops lines from the report's end and says how many.

A Send back on an Orbit Task finds no live Thread, so what it composes is the next launch's prompt,
which already carries the note. `preview_launch` adds the packet there when the newest verdict is a
Send back and the work it was given on was Orbit's. The modal shows it whole before anything is sent,
and the launch sends the text the preview kept.

## 2. The branch cut (T031)

"Orbit's work" is under review when the Task went into Review after the run's last child began and
nobody else took it up again in between, read from the board's moves; a checkout left by an earlier
attempt is then not what is merged.

`orbit_report` answers `cut { candidate, base, branch, into }` or `cut_problem`. Approve sends that
whole as `orbit_cut`, a new argument of `task_verdict` and `gate_answer`, and the host refuses any
other (`orbit_candidate_moved`). Not `head`: that is an Approve of a pull request's commit, which
merges nothing here, and the two can name one commit. Under the board's transaction, after the destination checkout was
found clean, it cuts `task/<key>` (or `task/<key>-<run>` when that name is taken) at the candidate,
squashes it as any Approve does, and deletes that branch. A squash that fails deletes it too:
Orbit's ref keeps the candidate, and a branch left behind would take the name of the next press.

Refused, each with its reason: no report read, no candidate, a candidate Git does not hold, a merge
base with the current branch that is not the report's base (the squash would bring commits Review did
not show), and a run that delivered its own branch.

## 3. The override answers a tree

`orbit_override` becomes `{ reason, tree_hash }` in `task_verdict`, `gate_answer` and `pr_merge`. The
host refuses a reason whose tree is not the one the current verify names. Merge accepts the newest
Approve's reason when its recorded sentence names the same tree. No schema step: the verdict note
already holds "Orbit verify: <verdict> on <tree>, as reported by orbit. Override reason: <reason>".
A person can type that line too, so the run's record has to hold it as well. A verify that named no tree is answered at that press only.

`orbit_runs` adds `overridden_tree`, so Review does not ask at Merge for what the host will accept.
No new command, no board schema step, no new process.
