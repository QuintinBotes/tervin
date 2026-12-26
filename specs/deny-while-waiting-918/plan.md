# Plan: a deny rule reaches a request that is already waiting (#918)

**Surface**: the rules engine's approvals and audit (protected). One Codex review, of the built diff.

**Problem.** `RulesEngine::resolve_held` takes a request out of the pending set and answers
`Approved` without reading the rules again, so a deny added while it waited does not stop it.

**Change.**

1. A held request keeps the `ActionContext` it was asked in and whether it came over the control
   socket. Both stay inside the engine; `ApprovalRequest` does not change.
2. Step 1 of `decide` (the first deny rule that is on, speaks for the place and matches) becomes
   one function, read by a new evaluation and by an approval. So actor, host, folder, project
   scope, worktree mapping and the control-socket flag are read the same way in both.
3. `resolve_held`, for `Approve` only: finds the place first, with no lock held, then holds the
   rules' read guard over both the deny check and the removal from the pending set. A rule swapped
   in before that guard denies; one swapped in after it came after the approval. Lock order is
   `rules`, then `pending` or `grants`, which is the order `decide` has; nothing takes `rules`
   while it holds either of the others.
4. A match answers `ResolveResult::Denied { rule: Some(name), .. }` with no grant. A rule that asks
   or allows changes nothing: an approval never becomes a second question. A person's denial and
   an edit are as before (an edit's text already goes through the rules again).
5. `resolve_denied` is the same step alone, for `resolve_request` to call before Touch ID. It takes
   the request, so a rule removed a moment later cannot turn it into an approval nobody confirmed
   with a fingerprint. The check in `resolve_held` still covers a rule added during the prompt.
6. `resolve_request` first lets the place's own `.tervin/policy.yaml` come into force
   (`project_rules::meet`), as placing a new request does.
7. The audit row's actor is `tervin`, its detail names the rule, and the answer carries that
   sentence as `notice`, which the sheet, a banner and the menu bar item already show.

**What spec 006 said.** Its revision 2 had this check and withdrew it for two reasons: the denial
was recorded in the person's name, which 7 answers, and it was not ordered against the release of
the action. It is ordered here against the rule coming into force, which is what #918 asks. A rule
that comes into force after the approval was decided, while its row is written and before the agent
hears it, still does not stop it, as one that arrives after a new request was allowed does not.
Spec 006's sentence, Settings and `docs/AGENTS.md` now say what an approval does.

**Not changed.** What a held agent hears for a denial, the wire words, the schema, the hooks.

**Tests.** Engine: a rule added while waiting; scope by project, asks, allows and rules switched
off; a control rule; a race. App: the audit row, the notice, no fingerprint, a rule added during
the prompt, a policy file written while waiting, and a held agent told no.
