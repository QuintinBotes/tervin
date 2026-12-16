# fix-security-14: plan

Three pre-existing findings of fix-security-12's and fix-security-13's reviews. Protected surfaces:
the rules engine's evaluation (#654), approvals and audit (#650, #651), the Ledger's seal (#650,
#651) and the Claude hook protocol (#650, #651). One Codex review of the built diff (owner,
2026-12-10).

1. #654. `decide` rates the line before it asks the vouch. On a Critical line no allow rule
   decides, so a project's allow (the only kind the vouch is asked about) is not looked up at all:
   the vouch reads SQLite and the filesystem, and a held request must not wait on either. The
   override's name in the request's reason comes only from an allow that needs no vouch; a project
   allow on a Critical line is not named, rather than named unverified.
2. #651. `decide_reporting`'s report becomes `Delivery { Unheard, PassedOn, Stopped }` in place of
   `bool`. The hook server says `Stopped` on a runtime given `onFailure: "block"`, `PassedOn` when an
   older runtime's client sent `delivered`, and `Unheard` (or drops the sender) otherwise. The
   arbiter seals `enforced_deny` only on `Stopped`; on `PassedOn` it writes a `delivered` audit row
   saying the runtime's own handling is not seen, and no Run; on `Unheard` the `undelivered` row as
   before. An older runtime's refusal is then never sealed as enforced: Tervin cannot see whether
   the client exited 2 after it said `delivered`.
3. #650. The hold's drop guard owns the hold's receiver and the delivery report. When the decision
   future is dropped (the hook hung up), it stops waiting first and then reads the receiver: a
   denial sent before that is the person's decision, already recorded by `resolve_request`, and
   gets the same delivery report as one the future read (`refuse_once_delivered`); only no answer
   writes `unanswered` and `enforced_unanswered`. The hook server, on a hang-up, reports `Stopped`
   on a runtime that blocks a failed hook (it is stopped whatever became of the answer) and drops
   the report otherwise (`Unheard`).

Tests, each seen failing first: `policy` `a_critical_line_is_held_without_asking_the_vouch`,
`denial_first` `a_rules_denial_an_older_runtime_was_told_is_delivered_and_not_sealed_as_enforced`,
`a_persons_denial_sent_as_its_hook_hung_up_is_kept_with_its_delivery`, and a hooks unit test that a
hang-up on a fail-closed runtime reports `Stopped`.
