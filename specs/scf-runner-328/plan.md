# Plan: Tervin as SCF's local runner (#328)

Built after `scf-act-042`, on its HTTP code and under the same owner decision. Wire format:
SCF `docs/architecture/runner-protocol.md` and `apps/api/scf_api/routers/runner.py` at `30de54b0f`.

1. **Off until asked for.** The person presses Register once per server (needs a token with
   `register_runners`). Tervin keeps the runner's id with the URL. No lease is ever taken without a press.
2. **Never a blind lease.** SCF lets a run be leased once and fails it when the lease is lost. Tervin
   reads the run first and leases by `run_id`, only when its repository is a remote of the open project.
   One lease at a time.
3. **The lease becomes a Task** whose source is the SCF run. SCF's text is untrusted: it is shown in the
   ordinary launch sheet, which the person launches. The worktree starts at `base_commit` on `branch`.
   Tervin Rules gate the agent as for any Task.
4. **The lease token is held in memory only**, renewed at a third of its life. When Tervin closes or a
   renewal is refused, the Task says "lease lost" and its work stays in the worktree. Never "failed".
5. **Events sent:** `tool.requested`, `tool.completed`, the three `permission.*`, `git.changed` and
   `cost.updated`, with the tool's name and kind, the decision and counts. Not sent: agent messages,
   command output, file contents, prompts. `gated: true` only where Tervin Rules could have stopped the
   action. Ids make a repeat harmless; a queue that overflows says how many it dropped.
6. **The result needs a press.** The person sees the diff, then "Send to SCF" sends `git bundle create
   <base>..<branch>` with the attestation (model, tool names, isolation: only what was observed). "Give
   it back" sends `failed`. Uncommitted changes are named and block sending.
7. SCF checks and delivers. Tervin says "sent" and then what SCF says, never "delivered" on its own word.

## The build

One new module, `crates/tervin-app/src/scf_runner.rs`, on `scf.rs`'s `request`, `act`, `Desk` and
`cleaned`. No board schema change: the lease's facts are one `kv` row beside the Task, as the link
of `scf-act-042` is.

| File | Change |
|---|---|
| `scf_runner.rs` (new) | register, look, lease, renew, events, result, give back, ask, reconcile, IPC |
| `scf.rs` | the shared helpers become `pub(crate)`; a request's bound grows with its body |
| `git-service/src/lib.rs` | `remote_web_urls` (every remote), `outgoing` (each commit a bundle sends), `bundle` |
| `work.rs` | a leased Task's preview starts at `base_commit` on `branch` and carries the Task's own text; only a person launches it; a Task whose lease is held is not deleted; the card carries the lease |
| `commands.rs`, `lib.rs` | the event pump hands each event to `observe`; commands; reconcile at start |
| `ui/src/surfaces/board/ScfRunner.tsx` (new) | Register, look at a run, take it |
| `ui/src/surfaces/board/ScfResult.tsx` (new) | the diff, Send to SCF, Give it back, Ask SCF |

**Stored keys** (`kv`, all under `scf.`, which `settings_set` already refuses):
`scf.runner.<sha256 of the URL>`: the runner's id and `observed_by`. `scf.lease.<task id>`:
server, run, repository, base, branch, state and the last words. Never the lease token.

**IPC**: `scf_runner_state`, `scf_runner_register`, `scf_lease_look`, `scf_lease_take`,
`scf_result_sheet`, `scf_result_send`, `scf_lease_give_back`, `scf_lease_ask`. The window is their
only caller: no `ctl` verb, MCP tool, rule, trigger or routine reaches one.

**What says which repository a run is on.** SCF's run read names none, so Tervin reads the run
(`GET /agent/runs/{id}`), then the board task it names (`GET /board/tasks/{id}`), and refuses where
that task does not name exactly one repository or no remote of the project is it. After the lease
the answer's `run_id`, `repo` and `base_commit` are checked again.

**One lease at a time**, over every window: a lock file (`hold_task_alone` on the name `scf-lease`)
the kernel frees with the process. That is also how a start tells a lease a closed window left from
one another window still holds.

### A lease's states

```
none -> press -> held | refused (SCF's words) | unseen (SCF may have leased it; the token is lost)
held -> press -> sending -> sent | given back | held again (refused 413, 422; or not sent)
                         -> held, answer not seen: the token is kept
held -> lost
```

Every way it ends, each dropping the token and freeing the lock:

| End | When | Said |
|---|---|---|
| `sent` | SCF answered 204 to the result | "Sent to SCF." and, asked for, what SCF says of the run |
| `given_back` | SCF answered 204 to `failed` | "Given back. SCF ends the run as failed." |
| `unseen` | the result's answer was not seen, and the next renewal is refused, or Tervin closed | "Sent, and SCF's answer was not seen." |
| `lost` | a renewal or the result is refused as over; Tervin closed; Settings names another server | "Lease lost", why, and that the work is in the worktree |

A renewal that is refused, or a server changed, while a result is in flight waits for the result's own
answer, and ends the lease after it where that answer did not.
No answer, a redirect, 408, 429 and 5xx are not SCF's no: the renewal is tried again and the Task
says since when SCF has not answered. A renewal that succeeds after an unseen result says the result
did not arrive, and it can be sent again.

### Events

A queue of 1,000 in memory, batches of up to 100, each event's id Tervin's own. An event is composed
from the tool's name, its kind, the decision and numbers; no text of an agent, a command or a file is
read into it. `git.changed` is Tervin's own reading of the worktree after a tool finished: commits
and files, as counts. `gated` is true for a permission event Tervin's arbiter answered, and for a
finished call the audit says a rule or a person decided. SCF refuses `gated` on `tool.requested` and
`cost.updated`, so it is never set there. 503 and no answer send the same batch again; 422 drops it,
counted; 409 (SCF holds 10,000 a run) stops them, counted.

### Tests

`crates/tervin-app/tests/scf_runner.rs`, against a server written in the test, real git repositories
and a scripted local agent: registered once; no lease without a look; another project's run, a run
with no one repository and an answer about another run are refused; two presses and two windows send
one request; the token is in no `kv` row, Ledger row, prompt, environment or answer to the window;
renewed at a third; refused is "lease lost"; a 503 or a cut answer is not; a changed server ends it;
a crash mid-result is "not seen" and a crash while held is "lost"; the launch starts at `base_commit`
with SCF's text in the prompt shown; a routine cannot launch it; the events' exact fields and ids
under a 503; the overflow is counted; uncommitted files block; the bundle is read back by git and
holds the one branch; a result that changed since it was shown is not sent; 413 keeps the lease.
UI: `scf.dom.test.tsx`.
