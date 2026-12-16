# fix-security-11: plan

Protected surfaces touched: the rules engine's approvals (when a grant goes in force, #621), the
approval path's delivery and banner (#500, #501), and ledger attribution of a control-socket
submit (#586; `origin.rs`, not the seal). One Codex review of the built diff, by the owner's rule
of 2026-12-10.

- **#621.** `RulesEngine::put_in_force_if` puts a grant wider than once in force only if the
  release, run under the grants lock, says the agent heard it. Under the lock so an agent woken by
  it cannot ask again before the grant is there (fix-security-10 review, finding 2).
- **#586 remainder.** A control-socket dispatch is filed as still being written. A claim that finds
  one waits, at most 1 s, for the write's outcome: a failed write withdraws it, so the person's
  Block that ended meanwhile is theirs; past the bound it is claimed as before.
- **#500.2.** An ACP request that offers no once-only allow option is not put to a person: nothing
  they answer could be delivered as an approval. It is refused at once (its reject-once option, or
  `cancelled`), and the Thread says why.
- **#501.1.** The approval banner is posted only while the engine still holds the request and its
  hold has not run out, so an answer given while the banner job was queued leaves no banner.
- **#500.1 hook acknowledgement** (an approval sent in-process before the hook's disconnect is
  noticed): not attempted; it needs the hook client to acknowledge the reply.
