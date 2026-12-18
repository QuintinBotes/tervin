# Spec 026 review gate (T002)

Branch `feat-stack-026`, cut from `origin/v3-p4-models`. One independent read-only review of
the built diff by Codex (`gpt-6.3-astra`, `--sandbox read-only`, reasoning effort high), as
`brief-common.md` asks for a change touching protected surfaces.

## What is protected here

- The IPC command surface in `tervin-app`: six new commands in `work.rs`
  (`partner_check`, `partner_launch`, `partner_stop`, `partner_answer`, `stack_status`,
  `stack_doctor`), and `partner_launch` refusing a window that is not a workspace.
- Approvals and audit: a partner process seals one Ledger Run with `Actor::Human`, the
  person's command as intent and the exit as observed (T016, owner decision T039).
- The outbound list: `bin/stack-partner` is a new `OUTBOUND` row and a `SECURITY.md` row.

Items (a) and (b) of T002 (the classifier's `Publishing` findings and `publish_guard.rs`) were
built and reviewed on `feat-publishing` (T008 to T011); item (c) (`HookRun.updated_input`) is
not built on this branch (T004, T005 left out, see tasks.md).

## The brief, items (d) to (h)

(d) the six commands, and that no trigger, `.tervin/` step, `tervin ctl` verb or agent path
reaches `partner_launch` (FR-007); (e) one sealed Run per partner process; (f) the `OUTBOUND`
row and the `SECURITY.md` sentence, including the user's `partner-ledger.jsonl`; (g) the
child's environment: Tervin's own passed through, no `STACK_*` or `CLAUDE_CONFIG_DIR` set,
added or widened; (h) Stop signalling the process group Tervin created and nothing else.

## Verdict and findings

Run 2026-12-18 on `36526816` (`codex exec -m gpt-6.3-astra --sandbox read-only`, effort high); the
verdict, NO-GO, is in [review-round1.md](review-round1.md). One review, as the owner's 2026-12-10
rule asks; what each finding became:

| # | Finding | Introduced? | Resolution |
|---|---|---|---|
| 1 | A fabricated or replayed confirmation launches | replay: introduced; fabrication: the house model | Fixed for replay: a sheet's slug launches once per Task (`a_confirmed_sheet_launches_once_and_pressing_it_again_is_refused`); the sheet is read again when a run ends. A workspace webview calling `partner_launch` with a line it built is the same trust as `orbit_launch` and every other confirm-then-invoke command: Tervin Rules still reads the line. Not changed. |
| 2 | A brief linked outside the repository | introduced | Fixed: the sheet names where the brief leads (`a_brief_that_links_outside_the_repository_is_named_by_where_it_leads`); a brief starting with `-` is refused (`a_brief_named_like_an_option_or_stdin_is_refused`). An absolute brief stays allowed, and is shown as given. |
| 3 | Review sends the project root's checkout | introduced | Fixed: a review runs in the Task's own checkout when it has one, and the sheet names it (`a_review_of_a_task_with_its_own_checkout_runs_in_that_checkout`). |
| 4 | Quit leaves no sealed Run | introduced | Fixed: `partner::stop_all` on `RunEvent::Exit` stops each run and waits up to 8 s for its seal (`partner_quit.rs`). A crash still leaves none; no pending record is kept. |
| 5 | A failed ledger append is lost | pre-existing pattern | Not changed: `gates.rs`, `connect.rs` and `knowledge.rs` log and say so the same way; the sentence on the run says it was not sealed. |
| 6 | A disabled or second stack install is run | introduced | Fixed: only the one enabled install is run; two enabled run neither (`stack::tests`). |
| 7 | Stop signals the wrapper's child groups | introduced, by design | Not changed: the groups signalled are led by direct children of the wrapper Tervin started (macOS `timeout`), found while the wrapper is held stopped; no unrelated group was shown. A descendant that ignores SIGTERM after the wrapper exits is not followed. |
| 8 | A stale Stop stops a newer run | introduced | Fixed: `partner_stop` takes the run's slug (`a_stop_for_another_run_leaves_the_running_one_alone`). |
| 9 | A partner's checkout overwrites one an ordinary launch gave | introduced | Fixed: `set_task_checkout` writes only a Task with no branch or worktree (`a_task_that_took_a_checkout_while_the_partner_ran_keeps_it`). |
| 10 | Review cannot read the partner's worktree | introduced gap | Not fixed: `git_diff` admits only Thread worktrees; Review reading a Task checkout no Thread owns is its own change. The Board card names the branch and worktree. |
| 11 | The child's PATH is replaced | introduced, by design | The house pattern (`gh`, `orbit`, `proofmesh`); SECURITY.md now says so. |
| 12 | A reused slug reads another run's answer | introduced | Fixed with 1. A relative `STACK_PARTNER_STATE` is still resolved from Tervin's directory. |
| 13 | A FIFO `last.json`, unbounded stderr | introduced | Fixed: answers open non-blocking and only as regular files (`a_last_json_that_is_not_a_regular_file_is_refused_without_blocking`); `stderr.log` is read from its last MiB and live stderr lines are cut at 4 KiB. |
| 14 | The Run's intent is not the command verbatim | introduced | Fixed: the intent is the line (`a_partner_process_seals_one_run_with_the_command_as_intent_and_the_exit_as_observed`). The sub "Tervin decided the launch…" is the Runs view's to draw (048 T080); `Run` has no field for it. |
| 15 | Scope typing drops the space | introduced | Fixed (`a_space_typed_between_two_scope_globs_is_kept`). |
| 16 | A doctor that printed nothing shows nothing | introduced | Fixed: the exit, and which bound stopped it, are drawn with no lines (`a_doctor_stopped_at_its_output_bound_says_so_instead_of_drawing_nothing`, `a_doctor_that_printed_nothing_still_shows_how_it_ended`). |
| P3 | Timeout bounds, option-shaped scope and base, stale Board on `partner://changed` | introduced | Not changed. The `stateDir` string now says stderr.log is read when last.json is missing. |
