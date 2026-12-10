# A request a person must answer, once

Written 2026-11-05. A plan for adversarial review before the approvals path changes
(`crates/agent-runtime/src/runtime.rs`, `crates/rules-engine/src/policy.rs`,
`crates/tervin-app/src/state.rs`, `ui/src/components/ApprovalSheet.tsx`), as CLAUDE.md requires.

## Why

Spec 027's Codex gate answers Codex's approval requests, and there Tervin's `accept` is the decision
itself. Three reviews of that gate (`specs/027-codex-app-server/review-gate.md`) found that nothing
today lets a caller demand that a person answer: `TervinArbiter::decide` hands every request to
`RulesEngine::evaluate`, where a standing grant, an allow rule or the low-risk path answers before
anyone is asked, and `resolve` turns an `Approve` of any scope into a standing grant whatever scopes
the request offered. The sheet draws the Workspace button unconditionally (`ApprovalSheet.tsx:766`).

## The change

1. **`ArbiterRequest.answering: Answering`**, `enum Answering { Policy, HumanOnce }`, with `Policy`
   what every existing caller passes (Claude's hook and `can_use_tool`, ACP, the app's own routes), so
   no existing behaviour moves.
2. **`RulesEngine::evaluate_with(action, kind, ctx, answering)`**, with `evaluate` calling it with
   `Policy`. Under `HumanOnce`: step 1 (deny rules) runs as now, because a rule that holds something
   back can only hold more back; steps 2 to 5 (forced prompts, grants, allow rules, the low-risk
   allow) are skipped; the result is always `RequireApproval` whose request has
   `available_scopes: [Once]` and a new `once_only: true` (`#[serde(default)]`, so a stored request
   from an earlier build reads `false`). The classifier still runs, so the sheet shows the real risk
   and its reasons.
3. **`resolve` enforces it.** For a `once_only` request: `Approve { scope }` with any scope but `Once`
   is refused as `ResolveResult::Refused { reason }` ("This request can only be approved once"),
   leaving the request pending so the person can answer again; `EditAndRun` is refused the same way
   ("This agent runs its own command; an edited one cannot be sent back"); `AddRule` adds the rule
   (the person's explicit act) but never runs the request on its strength (`run_now` is ignored, and
   the request stays pending). `Deny` is unchanged. No grant is ever created from a `once_only`
   request.
4. **`TervinArbiter::decide`** passes `request.answering` to `evaluate_with`; the hold, the banner, the
   audit row and `wait` are unchanged.
5. **The sheet** draws the Task and Workspace buttons only for scopes the request offers, which is
   already how Task is drawn (`ApprovalSheet.tsx:752`), and hides Edit and Add rule for a `once_only`
   request, with a line saying "Codex asks about this one command; it can only be approved once."
   `api.ts` mirrors `once_only`.

## Tests, written first

- `rules-engine` `policy.rs`: `a_human_once_request_is_never_answered_by_a_grant_or_a_rule` (a
  Workspace grant and an allow rule for the exact action exist; `evaluate_with(HumanOnce)` still
  returns `RequireApproval` with `[Once]` and `once_only`);
  `a_human_once_request_still_meets_a_deny_rule`;
  `a_low_risk_human_once_request_still_asks`;
  `a_once_only_request_cannot_be_approved_for_longer` (Workspace and Task are refused, the request
  stays pending, no grant exists, then Once approves);
  `a_once_only_request_cannot_be_edited_or_ruled_into_running`;
  `a_request_stored_before_once_only_reads_as_policy` (JSON without the field).
- `tervin-app` `state.rs`: `the_arbiter_asks_a_person_when_the_caller_demands_one` (an allow rule
  exists; a `HumanOnce` request is held, not allowed).
- `ui`: `approval.scopes.dom.test.tsx` `draws_only_the_scopes_a_request_offers` and
  `a_once_only_request_offers_no_edit_and_no_rule`.

## Not in this change

Using `HumanOnce` from the Codex adapter (spec 027 Revision 4, after this lands); removing a pending
request from the sheet when its session ends (open, named in 027's capability text).

## Review (2026-11-05, adversarial, Codex): no-go until amended, and the amendments

1. **The refusal has a whole path.** `RulesEngine::resolve` checks a `once_only` request's outcome
   **under the pending write lock and before removal**; a refused outcome leaves the request in place
   and returns `ResolveResult::Refused { reason }`. `resolve_request` (`commands.rs`) answers it with the
   wire word `once_only` and its reason, writes no audit row and wakes nothing, exactly as `unconfirmed`
   already does. This is an IPC response change: one new word. `ApprovalSheet.tsx`'s `NOT_CONFIRMED`
   gains it, `api.ts` names it, and the step runner's `not_decided` already absorbs a word it does not
   know.
2. **`AddRule` is refused** for a `once_only` request, whatever `run_now` says: adding a rule is never
   an answer to it, and rule creation is available on its own in Settings.
3. **`EditAndRun` is refused** and never reaches `ReEvaluate`.
4. **A forced-prompt rule's reason is kept**: under `HumanOnce` step 2 still runs to find its reason
   (a user-written warning), and only its effect is moot, because the request is asked about anyway.
5. **`Answering` lives in `tervin-core`**, below both `agent-runtime` and `rules-engine`.
6. Tests added: a refusal leaves the request pending and a later `Once` or `Deny` answers it; the
   `once_only` flag round-trips through serde; two concurrent answers produce one decision.

Checked by the review and sound: the banner, the menu and the inbox all answer through the shared
resolver with `Once`; `tervin ctl` has no approval-answer verb.

## Review of the built change (2026-11-05, adversarial, Codex): no-go on two P2s, both fixed

- **A stale edit reached a once-only request.** An edit typed on one request survived that request
  being answered elsewhere (the banner, the menu) and appeared on the once-only request behind it,
  hiding Allow once and offering "Run edited command", which the host refuses. Codex reproduced it
  against the real component. The sheet now holds an edit with the id of the request it was typed on,
  and never draws the edit branch for a `once_only` request. Test:
  `an_edit_left_on_one_request_does_not_reach_the_once_only_one_behind_it`.
- **A fingerprint was asked for an answer that would be refused.** `resolve_request` now refuses an
  answer a `once_only` request does not take before `confirm_high_risk`, using the engine's own
  `once_only_refusal`; `resolve` still checks again under its lock. Test:
  `a_once_only_answer_it_cannot_take_asks_for_no_fingerprint`.
- **Tests the review found missing**, added: `a_refused_answer_then_a_denial_denies` and
  `two_answers_at_once_decide_a_once_only_request_exactly_once` (200 rounds of three threads).
- Found sound: no route answers a `once_only` request automatically or with a standing effect (the
  banner, `answer_from_banner`, the menu, the inbox, the inspector); `Policy` callers keep their
  decisions; step 2's reason is kept; `Answering` serialises as `policy` / `human_once`.
