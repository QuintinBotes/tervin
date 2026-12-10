# Permission levels for Roles, and a token limit for Tasks (#100, #111)

Owner, 2026-12-10: "build a permission level per Role; stricter than the rules only, never looser"
and "build a token limit per task, off until the owner sets a number; the agent pauses and asks."

- **One place.** Every agent decision goes through `TervinArbiter::decide` and then
  `RulesEngine::decide`. Both terms travel in `rules_engine::Terms`, a required argument of
  `ActionContext::agent`, and are applied after the deny rules and before anything that allows.
  `every_answer_to_an_agent_comes_from_the_one_place…` reads the source and fails on a second way.
- **The level** is copied to `AppState::launch_terms` before the agent starts, so editing the Role
  changes the next launch. *Ask* makes every action that is not a read `HumanOnce`. *Plan* denies
  it, except a fetch, which asks. A read is one Tervin can vouch for (`reads.rs`, Claude's own
  reading tools, a subject typed as a read). Claude with no gate is refused; Codex is kept in its
  read-only sandbox and refused on `codex exec`.
- **The limit** is `tasks.token_limit` (schema 8); `tasks.tokens_used` is added to from
  `AgentSession::tokens_used()`, the runtime's own total. The running count and the limit are held in memory while a Thread
  runs and the board is written behind it, so a refusal never waits on a database (#442). At the limit every action is `HumanOnce`
  with the numbers as its reason. A new limit withdraws those requests and puts each to the rules
  again. A Claude hook that runs out of time interrupts the turn; Codex and Muse, which mostly do
  not ask, are interrupted at the next token report.
