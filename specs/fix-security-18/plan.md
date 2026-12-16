# fix-security-18: plan

Protected surfaces touched: approvals and grants (rules engine use in `resolve_request` and the
arbiter), the audit rows an approval leaves, and `gate_of_call`'s reading of them (the Ledger's
gate for a call). One Codex review of the built diff, by the owner's rule of 2026-12-10.

## #687: a grant the hook never passed on

Decided: **a grant wider than once is put in force only once the agent's adapter reports it passed
the approval on**, for an adapter that reports delivery (Claude's hook; ACP below). Not "put in
force, then withdrawn on `undelivered`", because:

- withdrawal leaves a window, from the in-process send to the report (up to the hook's timeout),
  in which another call of the Task, or of the workspace, is allowed on a grant whose approval may
  never be heard; putting it in force later has no such window;
- withdrawal has to remove that one grant and not an identical one another approval gave meanwhile,
  which needs grant identity the engine does not have; not putting it in force needs nothing.

The cost: a call the agent makes in the moment between its hook acknowledging and the grant going in
force is asked again rather than allowed. That fails toward asking a person.

An adapter that does not report delivery (the waiter did not say it listens) keeps today's
behaviour: the grant goes in force under the grants lock as the agent is woken (#621).

Mechanism: the waiter says, when it is held, that its adapter reports delivery. An approval for
such a waiter leaves what it still owes with `Holds` before it is sent: the grant, and the
`undelivered` row. The waiter settles it once the report comes: `PassedOn` puts the grant in force,
anything else (including a dropped wait) writes the row and drops the grant. An approval that did
not reach the waiter takes it back, and `resolve_request` writes its own row as today.

## #688.1: quit before the report

Whatever `Holds` still owes at quit is written before the recorder closes: each is an approval
whose delivery was never reported, so `undelivered` is what is known. Owed and settled under one
lock, so a report racing the quit writes one row or none, never two.

## #688.2: `approved, unanswered, undelivered`

An approval's `undelivered` row now carries the approval's scope; a refusal's delivery rows carry
none. `gate_of_call` reads a scoped `undelivered` as qualifying only the newest `approved` before
it, so `approved, unanswered, undelivered` on a fail-closed runtime reads `EnforcedUnanswered`, and
on an older runtime the refusal's own `delivered`/`undelivered` still makes it `Observed`, in either
order. An unscoped `undelivered` (every row written before this change) is read as before.

## #688.3: ACP

The ACP adapter asks through `decide_reporting` for `session/request_permission`. An allow is
`PassedOn` once its allow-once option is written, and `Unheard` otherwise (a failed write, or
`cancelled`). A refusal is reported `Stopped` as it is decided, before the write: the agent is told
no in the protocol, and a refusal's report holds a recorder promise, so one waiting on a pipe the
agent does not read would hold up every other record (review finding 4). A person's ACP denial is
therefore sealed `enforced_deny` too, as a rule's already was. `fs/write_text_file` and
`terminal/create` are carried out by Tervin itself and do not report.
