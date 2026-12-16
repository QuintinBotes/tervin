# fix-security-13: plan

Protected surfaces touched: container isolation (#551), audit (#523), approvals/audit/ledger seal
and the Claude hook protocol (#236, #210). One Codex review of the built diff (owner, 2026-12-10).

- #551. `container_plan` refuses a saved extra mount whose source equals, lies under or contains
  the repository's common git directory (`git rev-parse --git-common-dir`), on the written and the
  canonical spelling, as it already does for Claude configuration locations.
- #523. `Recorder::close` at quit: every job queued from then on is waited for by whoever queued
  it, and the wait is for the count of jobs not yet run, not a marker queued once. A denial decided
  during quit is written before it is delivered.
- #236. `PermissionArbiter::decide_reporting` (default: `decide`) takes a receiver the adapter
  answers once it has sent a refusal on: `true` when the runtime was stopped. The Claude hook gate
  reports `true` on a runtime with `onFailure: "block"`, and on an older one only when its client
  sends `delivered` after writing the reason to stderr. The arbiter queues the `denied` audit row at
  once (the deny-before-row rule stands) and seals `enforced_deny` only on `true`; otherwise it
  writes an `undelivered` audit row and no Run. Adapters that do not report are unchanged.
- #210. The same report seals a Run for a person's denial of a held request on the hook. Adapters
  that do not report still write none (round 2's Codex-cancel and Muse findings stay out).

Not closed: a client that sends `delivered` and is then stopped by an older runtime before it
exits 2 (pre-existing, narrowed); the runtime's disposition itself is not observed.
