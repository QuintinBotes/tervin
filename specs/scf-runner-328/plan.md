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
