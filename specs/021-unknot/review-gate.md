# Review gate: spec 021, Unknot inside Tervin

One independent read-only Codex review of the built diff (the owner's rule of 2026-12-10), against
`origin/v3-p4-models`. Brief below; findings and what was done with each are recorded after it.

## Brief

This is a design and correctness review of a built change in Tervin (Rust workspace + React UI).
Read the diff `git diff origin/v3-p4-models...HEAD -- crates ui/src/lib/api.ts docs` plus any
uncommitted changes under `crates/` in the working tree, and specs/021-unknot/spec.md and plan.md
for intent. The installed Unknot is 0.5.1 (source at ~/projects/unknot, read-only for you).

Report findings as P1 (data loss, security, a gate weakened), P2 (wrong behaviour a person would
hit), P3 (minor). Every P1 or P2 needs a concrete input that triggers it and the line it lands on.
Say GO or NO-GO at the end.

What to check:

(a) The eight IPC commands in `crates/tervin-app/src/commands.rs` (`unknot_status`, `unknot_reach`,
`unknot_architecture`, `unknot_explain`, `unknot_diagnose`, `unknot_campaign`,
`unknot_campaign_spec`, `unknot_bundle`) and `crates/tervin-app/src/unknot.rs`: each spawns only
the verbs in `VERBS`; no human-only or writing verb is reachable; `diagnose` only from its command.
(b) Arguments from the webview (paths, `F-` ids, `CMP-` ids, slice ids, node ids) are validated
before argv and passed after `--`, so no value is read as a flag; check `project_path`,
`checked_id`, `checked_node`, `checked_slice`, and `Program::command`.
(c) `--cwd` is the project root Tervin holds, never a webview path; `unknot_reach`'s worktree
checkouts come from `state.worktrees`, not the webview.
(d) `work::write_campaign_spec` creates one new file through `spec_file`'s slug check and the
directory walk `save_spec_text` uses, refuses an existing path naming it, writes nothing under
`.unknot/`.
(e) `unknot::bundle` reads only `<project>/.unknot/runs/<run-id>/` for a run whose
`manifest.json` names that run id and the slice; links refused (directory and files, `O_NOFOLLOW`).
(f) The sealed Run row through `append_run` with `Actor::External { tool: "unknot" }`, at most one
per bundle path and project (mutex + ledger scan), intent = bundle path, gate `Observed`.
(g) Nothing in `unknot.rs` reaches `PermissionRequest`, `RiskAssessment`, the arbiter or the
Ledger's gate rows.
(h) `work::give_verdict_with` / `unknot_approval_note`: Approve on a Task whose body's first line is
`From Unknot slice <id> of <CMP-id>` is refused (`unknot_not_accepted`) unless Unknot's status says
the slice is `ACCEPTED`, or the person gives a non-empty reason, which the verdict note records.
A new optional IPC argument `unknot_override` on `task_verdict`. Check it cannot be bypassed by
the gate-answer path, and that a Task naming no slice never spawns Unknot.
(i) `LaunchConfig::with_agent_marker` and its three call sites (composer `thread_launch_config`,
`prepare_resume`, Board `attempt_launch`): `TERVIN_AGENT=<runtime id>` written last, a profile's
own pair removed; `crates/terminal-core/src/pty.rs` removes `TERVIN_AGENT` from a pane's
environment. Check containers (`isolation::wrap`) and anything that hashes or records `config.env`.
(j) The child process environment for Unknot (`env_clear`, PATH, HOME, UNKNOT_HOME,
XDG_CONFIG_HOME, GIT_ALLOW_PROTOCOL) and the bounds (time, output bytes, bundle file size).

## Findings and what was done (Codex gpt-6.3-astra, read-only, 2026-12-17: NO-GO, 4 P1, 8 P2, 3 P3)

Every finding below was introduced by this change unless marked pre-existing. Tests marked
"written after" were added with or after their fix, so they were not seen failing first.

| # | Finding | Done | Test |
|---|---------|------|------|
| P1-1 | A campaign Spec could inherit the approval of a board row left by an earlier file of the same slug | `write_campaign_spec` refuses `already_exists` while the board still holds the slug | `a_spec_row_the_board_still_holds_is_refused_and_lends_the_campaign_nothing` (written after) |
| P1-2 | Acceptance read from an ancestor `.unknot` or another campaign's slice | `Program::find` needs `<root>/.unknot` as a real directory; `approval_hold` matches slice id and campaign id | `a_project_inside_another_unknot_project_is_not_initialized`, unit `an_accepted_slice_of_another_campaign_does_not_release_the_approve` (written after) |
| P1-3 | Bundle reads raced a directory swap between manifest choice and file open | runs directory and run directory held as `CheckedDir`, files opened through the descriptor, size and kind checked on the open file | the symlink tests still pass; no dedicated race test |
| P1-4 | A body edit after Approve could release a PR merge for an unaccepted slice | `merge_pull_request` asks Unknot again after the serial lock | `a_slice_named_after_the_approve_is_held_at_merge_until_unknot_accepts_it` (seen failing with the check removed) |
| P2-5 | The UI had no way to send the override | `unknotOverride` on `taskVerdict` and `gateAnswer`, and on the `gate_answer` IPC (every Task carries a Pr gate, so the UI answers through it); "Approve over Unknot" in the verdict bar takes the note as the reason | `a_gate_answer_carries_the_unknot_override_like_a_task_verdict` (seen failing), `approve_over_unknot_takes_the_note_as_its_reason_and_sends_it_as_the_override` (seen failing) |
| P2-6 | Reads could write under `.unknot/` | `status` runs `--read-only`; the remaining writes are Unknot's own (WAL checkpoint, the `graph:hubs:` cache row), recorded in `tervin_writes_nothing_under_dot_unknot` | that test |
| P2-7 | Unknot spells obligation results `pass`, which sealed as Unobserved | `pass` and `passed` both count | `a_bundle_whose_obligations_all_pass_as_unknot_spells_it_is_sealed_ok` (written after) |
| P2-8 | Two spellings of one project recorded one bundle twice | dedupe keys on `project_key`; the cross-process race stays, marked `shortcut:` | `two_spellings_of_one_project_record_one_bundle_once` (written after) |
| P2-9 | Unknot falls back to a module of the same basename | the answer's root must be `module:<path>` or the row is `outside_map` | `a_path_named_like_a_mapped_file_elsewhere_is_outside_the_map` (written after) |
| P2-10 | `pty_spawn`'s own env could hand a pane `TERVIN_AGENT` | pairs named `TERVIN_AGENT` are filtered from a pane's config env | `a_pane_asked_for_tervin_agent_in_its_own_environment_still_carries_none` (seen failing) |
| P2-11 | A timeout kills the `unknot` shim, not its node grandchild | **pre-existing** in `binaries::run_bounded` (it kills the child it spawned, no process group); not changed here | none |
| P2-12 | T027 (Shared launch for a slice Task, `/unknot:apply` prompt) is missing | taken out: Board launch always makes an isolated worktree, and a Shared mode reaches launch, merge and records broadly | none |
| P3 | Verb check was a `debug_assert`; `slice_of` unvalidated; no per-call time budget across several spawns | the first two fixed; the third left (each spawn has its own bound) | unit tests on ids and the verb table |

## Each fix's test, seen failing with that fix alone reverted (2026-12-17)

The coordinator asked for this for the tests written after their fixes. I reverted one fix at a time in the working tree (not committed), ran its test, then restored the file with `git checkout`.

| # | Fix reverted | Test | With the fix reverted |
|---|---|---|---|
| P1-1 | `write_campaign_spec`'s `spec_by_slug` refusal | `a_spec_row_the_board_still_holds_is_refused_and_lends_the_campaign_nothing` | FAILED (unknot_campaign.rs:124) |
| P1-2a | `Program::find`'s check for `<root>/.unknot` | `a_project_inside_another_unknot_project_is_not_initialized` | FAILED (unknot_reach.rs:106) |
| P1-2b | `approval_hold`'s `campaign_id` match | unit test `an_accepted_slice_of_another_campaign_does_not_release_the_approve` | FAILED (unknot.rs:1259) |
| P2-6 | `status --read-only` | `tervin_writes_nothing_under_dot_unknot` | **still passed**: the fixture had no run left open by an exited owner, so a plain `status` had nothing to end. Strengthened by the new test `status_leaves_a_run_whose_owner_exited_open`, which reopens such a run and FAILED (unknot_campaign.rs:286) |
| P2-7 | counting `pass` as passed | `a_bundle_whose_obligations_all_pass_as_unknot_spells_it_is_sealed_ok` | FAILED (unknot_campaign.rs:145) |
| P2-8 | dedupe on `project_key` | `two_spellings_of_one_project_record_one_bundle_once` | FAILED (unknot_campaign.rs:161) |
| P2-9 | the root check, `roots == [module:<path>]` | `a_path_named_like_a_mapped_file_elsewhere_is_outside_the_map` | FAILED (unknot_reach.rs:127) |

All seven pass with their fixes restored.

P1-3 has no test. The swap would have to happen between two system calls in the same function, and a test has no way to pause there without a test-only hook added to the containment code. The symlink tests cover a link that is already in place.

What is still open, and belongs to Unknot, not Tervin: in 0.5.1, `graph`, `plan` and `explain` have no read-only mode. Each of them ends a run left open by an exited owner, marking it abandoned. Only `status` can be asked not to.
