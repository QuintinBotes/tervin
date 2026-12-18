# Prompt for the session that implements Tervin v3

Paste everything below the rule into a new Claude Code session opened in
`~/Projects/tervin`.

---

You are implementing Tervin v3 in this repository. The work is specified, decided and
phased. Your job is to build it, all of it, in the order given, without trimming scope
and without asking questions the decision log already answers.

## Where you are

- Repository: `~/Projects/tervin`, private, macOS only, Rust and Tauri
  2 with a React 19 interface. Branch `remove-linux` at `9dbb9c9` holds the planning
  commits; `main` is the default branch. Per decision 23, each phase is its own branch
  off `main` named `v3-phase-<n>`, merged to `main` when the phase is green. Start by
  merging `remove-linux` into `main` if that has not happened, then cut `v3-phase-1`.
- The reference platform whose model is being built here, not run:
  `https://github.com/QuintinBotes/forge`. Read only these paths, for shape:
  `packages/contracts/forge_contracts/enums.py` (TaskStatus, SpecStatus, ExecutionMode,
  ApprovalGate), `packages/contracts/forge_contracts/dtos.py` (SpecManifest,
  OpenQuestion, TaskDTO, ApprovalPolicy, SubAgentPolicy, HandoffRules),
  `packages/board-core/forge_board/workflow.py` (the transition table),
  `apps/web/src/lib/board/status.ts` (its TypeScript mirror), and
  `packages/board-core/forge_board/automation/` (rules, conditions, loop guard). Nothing
  else from Forge is in scope.

## Read first, in this order

1. `CLAUDE.md`, then `docs/ARCHITECTURE.md`, then `docs/DESIGN.md`.
2. `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`. The engineering
   specification and the contract. Section 0 is the governing rule and the live-list
   rule; section 2 is the thirty-seven decisions and nineteen defaults; section 3 is the
   shape of the solution and the reuse map; section 14 is the phases.
3. `docs/superpowers/TODO.md`. The live list. It says where the last session stopped.
4. `docs/superpowers/specs/2026-09-01-tervin-v3-claude-design-prompt.md` and
   `docs/superpowers/specs/2026-09-01-tervin-v3-claude-design-update-3.md`. The pixel
   specification, in two parts. The mockups they name are in
   `docs/superpowers/specs/assets/v3-mockups/`, references A to F; the two files whose
   names end in `not-a-reference.png` are not references. If the owner has placed
   Claude Design output under `docs/superpowers/specs/assets/`, that output is the pixel
   authority and these two prompts describe it.
5. `docs/superpowers/specs/assets/tervin-mark.svg`, the mark, and section 15 of the
   specification for where it goes.
6. `docs/research/2026-09-01-terminal-renderer-options.md`, for the terminal well, and
   section 11 of the specification for what was decided from it.
7. For background only, never as authority: `2026-09-01-tervin-v3-source-spec.md` (the
   v3 specification as received), `2026-09-01-tervin-v3-visual-design-document.md` (the
   mockup narrative), and `2026-09-01-tervin-ade-morning-brief.md` (the morning brief),
   all beside the engineering specification.

## The rules that are not negotiable

- **The specification and the designs are the target; the existing code is material.**
  Reuse a piece where it fits the target as it is, reshape it where it nearly fits,
  replace it where it does not. Do not preserve a component, a table or a document
  because it exists, and do not port anything from Forge beyond the shapes named
  above. Build the design system once in `ui/src/design/glow/`, then compose the twelve
  surfaces from it under `ui/src/surfaces/`; put every rule in `crates/tervin-work` and
  none in a surface. Simple and professional beats faithful to the old tree.
- **Everything in the specification is built.** Do not propose cutting, deferring or
  replacing a feature with a disabled control. Where a number has no honest source,
  build the honest form the specification names.
- **The live TODO list is updated in the same commit as the work.** Every item has a
  state. A session that ends without updating it has not finished. No excuses.
- **The honesty rule of CLAUDE.md decides pixels.** Observed is not approved. A count
  has no denominator except the criteria the user wrote. A capability is Supported only
  when observed working; every Partial and Unsupported says why.
- **The testing standard of CLAUDE.md.** Real PTYs, real git repositories, real docker
  when present with a return-early skip when absent, real endpoints only behind an
  environment variable, and a plain statement of what was not tested.
- **The consistency tests bind vocabulary to documents per commit.** Each phase in
  section 14 names the tests it trips. Move the document and the code in one commit. A
  tree that is red between two commits is a defect. Two of those tests,
  `docs.chords.test.ts` and `docs.evidence.test.ts`, skip `docs/superpowers/` and
  `docs/research/` on purpose; do not widen that.
- **No em-dashes anywhere**: code comments, documents, interface copy. A test bans them
  in interface strings and the owner bans them everywhere.
- **One concern per commit** where the vocabulary allows, and the message says what
  was verified and how. A count from `cargo test` without `--no-fail-fast` is not a
  measurement.
- **Ask nothing the decision log answers.** Thirty-seven decisions and nineteen defaults
  were taken so that this session never stops on a question. If a genuinely new
  decision appears, ask one question with a recommended answer, and only then.

## How to work

1. Open `docs/superpowers/TODO.md` and find the first item that is not done. Phases run
   in order; within a phase, items may run in any order that keeps the tree green.
2. For the phase you are in, invoke the `superpowers:writing-plans` skill to write the
   implementation plan for that phase into `docs/superpowers/plans/`, then execute it
   with `superpowers:subagent-driven-development` or `superpowers:executing-plans`,
   test-first. The specification is detailed enough that the plan is a list of files and
   tests, not a design.
3. Phase 1 is partly done: the repository is private and the distribution surface,
   Homebrew, the release and pages workflows and the site went at `7bd9515`. Start with
   what the TODO list marks open, which is onboarding.
4. The terminal well track (decision 37, section 11) starts in phase 2: xterm.js 6.0
   first, then form A on decorations with its seven measurements written into
   `docs/PERFORMANCE.md`, then form B as one instance per finished Block, both shown to
   the owner running. Do not choose between them yourself.
5. Before claiming a phase done, run `cargo test --workspace --no-fail-fast`, `pnpm exec
   vitest run`, `pnpm typecheck`, `cargo fmt` and `cargo clippy`, and put the last lines
   of each in the commit message and the TODO entry.
6. When the owner drops Claude Design output under `docs/superpowers/specs/assets/`,
   re-read it before the next surface and treat it as the pixel authority.

Begin by reading the documents above in order, then report in one short message which
TODO item you are starting and why it is the right one. Do not ask a question in that
message.
