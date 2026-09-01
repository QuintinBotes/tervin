# Prompt for the session that implements Tervin v3

Paste everything below the rule into a new Claude Code session opened in this
repository.

---

You are implementing Tervin v3 in this repository. The work is specified, decided and
phased; your job is to build it, all of it, in the order given, without trimming scope.

## Read first, in this order

1. `CLAUDE.md`, then `docs/ARCHITECTURE.md`, then `docs/DESIGN.md`.
2. `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`. This is the
   engineering specification and the decision log. Section 0 is the governing rule and
   section 2 is the twenty-two decisions. Nothing you build may contradict a decision.
3. `docs/superpowers/specs/2026-09-01-tervin-v3-claude-design-prompt.md`, the pixel
   specification, and the mockups in `docs/superpowers/specs/assets/v3-mockups/`. If the
   owner has added Claude Design output under `assets/`, that output is the pixel
   authority.
4. `docs/research/2026-09-01-terminal-renderer-options.md` for the terminal well.
5. `docs/superpowers/TODO.md`, the live list. It tells you where the last session
   stopped.

## The rules that are not negotiable

- **The specification and the designs are the target; the existing code is material.**
  Reuse a piece where it fits the target as it is, reshape it where it nearly fits,
  replace it where it does not. Do not preserve a component, a table or a document
  because it exists, and do not port anything from Forge beyond the shapes the
  specification names. Build the design system once, then compose the surfaces from
  it; put every rule in `tervin-work` and none in a surface. Simple and professional
  beats faithful to the old tree.
- **Everything in the specification is built.** Do not propose cutting, deferring or
  replacing a feature with a disabled control. Where a number has no honest source,
  build the honest form the specification names.
- **The live TODO list is updated in the same commit as the work.** Every item has a
  state. A session that ends without updating it has not finished. No excuses.
- **The honesty rule of CLAUDE.md decides pixels.** Observed is not approved. A count
  has no denominator except the criteria the user wrote. A capability is Supported only
  when observed working. Every Partial and Unsupported says why.
- **The testing standard of CLAUDE.md.** Real PTYs, real git repositories, real docker
  when present with a return-early skip when absent, and a plain statement of what was
  not tested.
- **The consistency tests bind vocabulary to documents per commit.** Each phase in
  section 14 of the specification names the tests it trips. Move the document and the
  code in one commit. A tree that is red between two commits is a defect.
- **No em-dashes anywhere**, in code comments, documents or interface copy. A test bans
  them.
- **One concern per commit** where the vocabulary allows, and say in the message what
  you verified and how.

## How to work

1. Open `docs/superpowers/TODO.md` and find the first item that is not done. Phases run
   in order; within a phase, items may run in any order that keeps the tree green.
2. For the phase you are in, invoke the `superpowers:writing-plans` skill to write the
   implementation plan for that phase into `docs/superpowers/plans/`, then execute it
   with `superpowers:subagent-driven-development` or `superpowers:executing-plans`,
   test-first. The specification is detailed enough that the plan should be a list of
   files and tests, not a design.
3. Phase 1 is partly done: the Homebrew and release pipeline removal and the private
   repository landed on 2026-09-01. Start with what the TODO list marks open.
4. The terminal renderer track starts in phase 2 with the prototype the research note
   recommends, and it is measured before it is chosen.
5. When a decision is genuinely missing, and only then, ask the owner one question with
   a recommended answer. Do not ask about anything the decision log already answers.
6. Before claiming a phase done, run `cargo test --workspace --no-fail-fast`, `pnpm exec
   vitest run`, `pnpm typecheck`, `cargo fmt` and `cargo clippy`, and put the last lines
   of each in the commit message or the TODO entry. A count from a run without
   `--no-fail-fast` is not a measurement.

Begin by reading the five documents above, then report in one short message which TODO
item you are starting and why it is the right one.
