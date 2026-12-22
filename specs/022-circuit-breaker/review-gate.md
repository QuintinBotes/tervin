# Spec 022 review gate (T003)

Branch `feat-breaker-022`, cut from `origin/v3-p4-models`. One independent read-only review of the built
diff by Codex (`gpt-6.3-astra`, `--sandbox read-only`, effort high), as the owner's rule of 2026-12-10
asks for a change to protected surfaces.

## What is protected here, and what was decided

(a) **The arbiter.** `TervinArbiter::decide_with` asks `cb check` after the Role's own refusal and before
publish-guard and the rules, only where a session file is at or above the call's directory or the one the
Thread was started in. Exit 2 denies with no sheet and no hold. Exit 0 decides nothing. Every other end
denies: another exit, the bound, `cb` not found, a `cb` that is not circuit-breaker's.

(b) **The bound.** `CHECK_BOUND` is 2 s, or what is left of the caller's hold if that is less, over all of
it: the look for a session file, the lookup of `cb` and every check. Nothing before it touches the disk on
the caller's thread. The time comes out of `wait`: the hold is counted from when the call arrived. Past the
bound the arbiter stops waiting and denies, whatever the answer would have been.

(c) **The spawn.** The child runs in the directory asked about, with `CLAUDE_PROJECT_DIR` removed and PATH
set to the directories Tervin searches. The lookup never starts a login shell.

(d) **The record.** circuit-breaker's refusal has actor and authority `circuit-breaker`; a refusal because
it gave no answer has `tervin`. Both are Ledger refusals with `Gate::EnforcedDeny`, delivered as every
other deny is. `DecisionAuthority` is not extended.

(e) **The argv** comes from the arbiter's `ActionKind` and `agent_runtime::runtime::tool_kind`, never from
a second list of hosts' names. A command is handed over after a space (spec, correction 3). Claude's PowerShell is asked about
twice, as a change and as its command, and both have to be permitted.

(f) **FR-007.** An agent's action on a file under `.claude/circuit-breaker/` that is not known to only read,
whatever kind its host's name for it gave, goes the `HumanOnce` way in
`RulesEngine::decide`: no grant and no allow rule answers it, and Once is the one scope.

(g) **Four IPC commands.** `circuit_breaker_found`, `circuit_breaker_session` and `circuit_breaker_phases`
read; `circuit_breaker_verb` runs `cb acknowledge <H..>`, `cb interrupt` or `cb end`. A root from the window
is one of the checkouts Review holds (`review_git::checkout`), asked in the directory its Thread was started
in, or the project; the `project` the window drew is sent too, and refused if another is open now. The verb is one of three,
its id is `H` and digits, and only a workspace window's command reaches it. `cb`'s JSON is passed
through, and Tervin reads from it only the fields its Block join needs.

(h) **The thirteenth Ledger moment.** `circuit_breaker::tell` appends one row per verb that started:
`Actor::Human`, `Gate::Ungated`, the command line as run, the exit as observed, `Unobserved` where Tervin
stopped waiting. A verb that never started writes none. A quit waits for the row, for as long as the
recorder makes a quit wait (5 s); a `cb` still running after that leaves none.

(i) **Provenance.** "observed in Block" needs a Block whose Ledger Run is an agent's, in the checkout and in
no checkout nested in it, with the record's exact
command and end, started between the last phase change before the record and the record. "verified" is
drawn only from `cb`'s own line. `check-stop` is given a Thread's last message only where one Thread is
in the checkout.

(j) **A plugin's own refusal.** The Claude normalizer credits a `PreToolUse` hook that denies in its JSON
to Claude Code. Tervin's hook client prints nothing on stdout, so that is never Tervin's.

(k) No outbound network call is added: `cb` is a local process.

## Decided not to do

- A call held for a person is not asked about again when the person approves it: the answer is about the
  phase the call was asked in. An `interrupt` meanwhile stops the next call.
- A call's own target is not searched for a session, only its directory and the Thread's.
- A symbolic link elsewhere that leads into the session directory is not followed by FR-007, for the reason
  `file_of` gives: a stalled share would hold up every request.
