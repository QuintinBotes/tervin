# Plan: answer an SCF approval and start an SCF run from Tervin (042 US4)

Owner's decision, 2026-12-24: Tervin may send the person's approvals, Task text, and a run's events,
code changes and results to the SCF server set in Settings. This replaces 2026-11-14's "reads and the
event stream only" and settles 042 T023 and 023 T035. The runner is `specs/scf-runner-328/plan.md`.

Wire format read on SCF `main` at `30de54b0f`: `apps/api/scf_api/routers/approvals.py`,
`packages/approval-sdk/scf_approval/models.py`, `apps/api/scf_api/routers/agent.py` (`CreateRunRequest`),
`apps/api/scf_api/auth/models.py` (`PersonalTokenCreateRequest`). Reimplemented, no code copied.

## Two credentials, because SCF never gives one token both powers

- **Starting** uses the variable 042 already names (a token minted with `start_runs`).
- **Deciding** uses a token minted with `decide` and surface `tervin`. It is pasted into a password field
  in Tervin, held in the host process's memory until Tervin closes or the person forgets it, and never
  written down. Not a variable: every pane and every agent inherits those, so an agent could approve its
  own gate. Not the Keychain: SECURITY.md says why an unsigned app does not use it.
  It is bound to the server URL it was given for; saving another URL drops it. No command returns it,
  and only "held" or "not held" crosses IPC.

## Deciding

1. The person opens one approval. Tervin reads `GET /approvals/{id}` and `/approvals/{id}/context` and
   draws what SCF says must be shown: goal, requirements, diff summary, verification, risks, precedents,
   `run_held`, `details_missing`, and the rest as raw. All of it is SCF's text, drawn as text.
2. The controls are the context's `available_actions` and no others. When `details_missing` is set there
   is no Approve, and SCF's sentence is shown. `cannot_decide` is shown the same way.
3. A press sends `POST /approvals/{id}/decision` with the action, the note, and on a spec gate the
   `fact_ids` that were on the screen. One press, one request; it is never retried on its own. Nothing
   else sends one: not `tervin ctl`, `tervin mcp`, an agent, a rule, a trigger or a shortcut.
4. The host sends only for an approval, server and context it showed: the window hands back the digest
   the read returned, and the host reads again and refuses when the gate has changed since.
5. An answer that did not arrive is "sent, and SCF's answer was not seen", never approved or failed.
6. Words: "Approved in SCF", because SCF enforces it. Never drawn as a Tervin Rules decision.

## Starting

1. On a Task, "Start in SCF" opens a sheet showing the exact text and repository to be sent. Nothing is
   sent until the press. No file, diff, scrollback or environment goes.
2. Body: `objective`, `description`, `acceptance_criteria`, one `repo_targets` entry from the project's
   remote, and `task_id`. A governed run needs a task on SCF's board. If a `start_runs` token may not
   create one (check), the person picks an existing SCF task from the board read, and the sheet says so.
3. The Task keeps a link to the run and shows it as SCF's. Its Tervin state does not move by itself.
4. `workflow_run_id` and `run_id` are kept: the agent run reads as not found until SCF's gates pass, and
   that is said rather than drawn as a failure.

## Both

- A Ledger Run per request, `Actor::Human`, gate `ungated`, with SCF's refusal as the outcome. No text
  sent, note or token in the Ledger.
- `scf.rs` keeps its URL rules, no redirect, no proxy, bounded answers, and takes both tokens out of every
  text SCF sends back. The outbound row and SECURITY.md change in the same commit as the code.
- IPC commands take ids and the person's words, never a URL or a variable's name.

## Tests

A hand-written HTTP server that checks method, path, body and header. At least: an approval changed since
it was shown is not sent; Approve is absent without details; the deciding token is in no child's
environment, `kv`, Ledger, log, error or IPC answer; a changed URL drops it; a cut connection is unknown;
a refusal is quoted; two presses send one request; the start sheet's text equals the body sent.
Not tested until the paired trial: a real SCF server.
