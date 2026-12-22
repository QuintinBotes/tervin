# Spec 022 review gate (T003)

Branch `feat-breaker-022`, cut from `origin/v3-p4-models`. One independent read-only review of the built
diff by Codex (`gpt-6.3-astra`, `--sandbox read-only`, effort high), as the owner's rule of 2026-12-10
asks for a change to protected surfaces.

## What is protected here, and what was decided

(a) **The arbiter.** `TervinArbiter::decide_with` asks `cb check` after the Role's own refusal and before
publish-guard and the rules, only where a session file is at or above the call's directory or the one the
Thread was started in. Exit 2 denies with no sheet and no hold. Exit 0 decides nothing. Every other end
denies: another exit, the bound, `cb` not found, a `cb` that is not circuit-breaker's.

(b) **The bound.** `CHECK_BOUND` is 2 s, and never more than half of what is left of the caller's hold,
because `run_bounded` can wait its limit twice. The time comes out of `wait`: the hold is counted from
when the call arrived. Past `most`, the arbiter stops waiting and denies, whatever the lookup is doing.

(c) **The spawn.** The child runs in the directory asked about, with `CLAUDE_PROJECT_DIR` removed and PATH
set to the directories Tervin searches. The lookup never starts a login shell.

(d) **The record.** circuit-breaker's refusal has actor and authority `circuit-breaker`; a refusal because
it gave no answer has `tervin`. Both are Ledger refusals with `Gate::EnforcedDeny`, delivered as every
other deny is. `DecisionAuthority` is not extended.

(e) **The argv** comes from the arbiter's `ActionKind` and `agent_runtime::runtime::tool_kind`, never from
a second list of hosts' names. A command is handed over after a space (spec, correction 3).

(f) **FR-007.** An agent's `FileWrite` under `.claude/circuit-breaker/` goes the `HumanOnce` way in
`RulesEngine::decide`: no grant and no allow rule answers it, and Once is the one scope.

(g) No outbound network call is added: `cb` is a local process.

## Decided not to do

- A call held for a person is not asked about again when the person approves it: the answer is about the
  phase the call was asked in. An `interrupt` meanwhile stops the next call.
- A call's own target is not searched for a session, only its directory and the Thread's.
- A symbolic link elsewhere that leads into the session directory is not followed by FR-007, for the reason
  `file_of` gives: a stalled share would hold up every request.
