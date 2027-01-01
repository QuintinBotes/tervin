# Plan: start a run from any Task, and safer approvals (#1071)

Four parts over what spec 042 and #328 built. Every request stays a person's press, asks the project's switch (`MayAsk`,
#1070) just before it goes, and is sent once. No new token: the variable's token starts runs and manages runners, the
pasted one decides. Nothing here uses a token with SCF's `write` permission.

## What SCF answers

Read in SCF's source at `ef043a9cd` (`origin/main`). All of it came in one SCF commit, `597a0175a` of 2026-12-31, so an
SCF before that one has none of it. Nothing was observed against a running SCF.

| Shape | Where in SCF |
|---|---|
| `POST /agent/runs` with no `task_id` gives 202 with `run_id`, `workflow_run_id` and the new `task_id`, for a person's credential and an objective that names a repository. The task goes in the workspace's oldest project | `apps/api/scf_api/routers/agent.py:519`, `services/agent_dispatch.py` `start_governed_run` |
| 409 `governed_run_requires_task: …` for a key of no person or an agent's token, and for everybody on an older SCF | the same |
| 409 `workspace <id> has no project to attach this to; …` | `packages/board-core/scf_board/exceptions.py` `NoProjectError` |
| `GET /approvals/{id}/context` has `revision`, a hash of all it shows | `packages/approval-sdk/scf_approval/models.py` `ApprovalContext` |
| `POST /approvals/{id}/decision` takes `revision`; 409 `approval_changed: …` where the context is another by then. Absent, it is not checked | `routers/approvals.py` `decide_approval` |
| `GET /approvals/{id}` has `cannot_decide`: a sentence, or null where the caller may decide. Older: only the list has it | `models.py` `ApprovalView`, `ApprovalSummary` |
| `GET /approvals/{id}/decisions` lists the votes, each with `counted`. Older: the route is there and `counted` is not | `models.py` `ApprovalDecisionRecord` |
| `GET /runner/registrations` is 200 with the caller's own `{id, name, observed_by}`. Older: 405, since only POST is there. Runners switched off in SCF: 404 | `routers/runner.py` `list_registrations` |
| `DELETE /runner/registrations/{id}` is 204, or 404 `runner not found`. A lease that runner holds is void, and SCF ends its run as failed | `routers/runner.py` `remove_registration` |

Both runner routes need `run_agent`, which a personal token with `start_runs` has; `register_runners` is for registering only.

**Otherwise than the issue says:** `counted` is on the votes, not on the answer to a decision or on the approval; SCF does
not say whether a runner holds a run; and the "has no project" refusal is a sentence with no code, so Tervin matches its words.

## What changes

1. **Start.** `scf::start` takes the SCF task as an `Option`. None sends the body the sheet shows and nothing more. The
   link then keeps the task SCF named. A Task started before on the same server has that SCF task filled in, so a second
   start does not make a second one. The two refusals are said in plain words, before SCF's own.
2. **Answering.** The decision carries the `revision` of the read whose digest is the one that was on the screen. On 409
   `approval_changed` the press is over: Tervin repeats nothing and asks the person to read it again.
3. **Who may, and the votes.** `cannot_decide` is taken from the approval, and from the list on an older SCF. Where
   neither has the field, the window says that SCF does not say. Opening an approval also reads its votes. They are not in the
   digest: they change nothing of what is decided, and a read of them that fails takes no answer away.
4. **Runners.** Two commands, `scf_runner_list` and `scf_runner_remove`, each on a press under Board, SCF, Run. A
   removal is confirmed on its row. It holds the lease's own lock (`scf-lease`) while it is sent, so none is removed while any
   Tervin on this board holds a run, and no run is leased meanwhile. Removing this Mac's own forgets it here too.

`scf::Act` gets a `method`, as a removal is a DELETE with no body. No schema, no new setting.

## What can go wrong

| Case | What happens |
|---|---|
| A start with no task is not answered | Unseen, as today, and the words add that SCF may have made a task, so to look there first |
| SCF runs it with no task (its development path) | Recorded, and the words say that SCF named no task |
| The approval has no `revision` | None is sent, and the window says that SCF will not catch a late change |
| The votes cannot be read | The approval is drawn, and the votes are said to be unread, never "none" |
| A vote with no `counted` | "This SCF does not say whether it counted" |
| 404 or 405 to the list | Said as runners switched off, or an SCF older than the list. Never an empty list |
| A removal is not answered | Unseen. This Tervin's own registration is forgotten, as SCF may still be removing it, and it registers again |
| 404 `runner not found` for this Mac's own | Forgotten here. Any other refusal keeps it |
| The list does not name the approval | SCF does not say who may decide |
| Two windows show the same start | One sends. The other is told that it changed, and its sheet says so when opened again |
| The runner is another Tervin's | Tervin cannot see its run, and the confirmation says what would be lost |

## Tests

`crates/tervin-app/tests/scf_act.rs`, `scf_runner.rs` and `ui/src/surfaces/board/scf.dom.test.tsx`, against the stand-in server:

- `a_start_that_names_no_scf_task_sends_none_and_keeps_the_one_scf_made`, `the_refusals_of_a_start_with_no_task_are_said_in_plain_words`
- `the_revision_that_was_read_goes_with_the_answer_and_a_change_scf_caught_is_sent_once`
- `who_may_decide_is_read_from_the_approval_then_the_list_and_is_unsaid_where_neither_says`
- `a_vote_is_said_to_count_only_where_scf_says_so`
- `runners_are_listed_and_one_is_removed_by_a_press`, `an_scf_that_lists_no_runners_is_said_to_be_that`
- `no_runner_is_removed_while_tervin_holds_a_run`, and the switch for both in `a_runner_asks_scf_nothing_for_a_project_it_is_off_for`
