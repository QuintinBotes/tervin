<!--
Sync Impact Report
- Version: template -> 1.0.0 (first ratification)
- Principles: I Honesty, II Real-thing testing, III Consent, IV Gate integrity,
  V Out-of-process extension, VI Host neutrality, VII One list, VIII Smallest complete change
- Templates checked: plan-template.md (Constitution Check reads these numerals), spec-template.md,
  tasks-template.md. No template edits required.
- Source of every principle: CLAUDE.md, docs/EXTENSIBILITY.md, SECURITY.md. Where this file and
  those disagree, those win and this file is amended.
-->

# Tervin Constitution

Tervin is an agent-native terminal workspace: a correct, fast terminal first, with Blocks,
Threads and Tervin Rules on top, and the surface from which Claude Code, Codex and Muse Code
are launched, watched, gated and reviewed. This file is the short form of the rules in
`CLAUDE.md`; a spec or plan that cannot pass the check below does not proceed.

## Core Principles

### I. Tervin never claims a capability it does not have (NON-NEGOTIABLE)

A capability is `Supported` only when it has been observed working, never because it was
configured. `Partial` carries a note, `Unsupported` carries a reason that says what to do
instead. An observation is never drawn as a gate: what Tervin can see but not stop is
"observed", not "approved". What cannot be classified is emitted as `runtime.unclassified`
with its raw payload. A count with no honest denominator is drawn as a count. An absence is a
sentence on the surface that names the phase or the reason, never a blank rectangle and never
a silent disabled control.

### II. Test against the real thing, or say plainly that you did not

Real PTYs, real shells, real temporary Git repositories, real protocols over real pipes, real
docker when present. Mocks only for what is genuinely external and slow, never for the thing
under test. Tests are named as claims about behaviour and assert the claim, not that code ran.
A test needing an absent binary returns early with the reason. Tests needing network,
credentials or a paid model are behind an environment variable and skipped by default; a
provider with an offline mode (`muse --provider echo`, `codex debug models --bundled`) is the
preferred route to a real-protocol test.

### III. Nothing leaves the machine, and nothing reaches a pane, without consent

No code path sends scrollback, file contents or environment the user did not attach, local
endpoints included. Every outbound request names its destination on screen. A picker fills a
pane and does not run; only a sequence consented to in full submits. Content arriving with
`git clone` (`.tervin/`, `specs/`, a repository's routing rules or tool config) is untrusted
data until its bytes are consented to, and it may never change an executable path, inject
environment, enable an external service, enable content logging or change permission
behaviour.

### IV. A gate that says "denied" denied it

Every action that can be blocked passes the Tervin Rules engine on a route where a denial
means the bytes were never written. A Claude Code hook answers only `deny` or `defer`, never
`allow`. An approval binds to the digest of the text that was displayed. Changes to the rules
engine's policy, approvals or audit, the Ledger's seal, the SQLite schemas, the IPC command
surface or the shell-integration hooks require a written plan and an adversarial review before
code.

### V. Extension happens out of process, through channels the gate can see

In-process plugins are refused permanently (`docs/EXTENSIBILITY.md`). Tools reach Tervin as
processes across a protocol (agents, MCP), as CLIs whose machine-readable output Tervin parses
and draws itself, as data the gate can evaluate (`.tervin/`, triggers), or as one gated,
audited verb at a time on `tervin ctl`. Tervin draws every pixel. No tool renders its own
chrome in Tervin's window, and no tool's verdict is drawn as Tervin's own.

### VI. Every agent host is a first-class runtime, and none is privileged in the core

Claude Code, Codex and Muse Code are adapters behind one `AgentRuntime` interface; no crate
below the adapter knows which agent is running. Each adapter declares its capabilities from
what its own binary reports. Choosing which host runs a task is a deterministic, explainable,
user-owned decision; a rule is a preference, never a claim that one agent is better. Once a
task has started, Tervin never silently switches it to another agent.

### VII. There is one list of anything, and the others are bound to it

Surfaces, events, IPC commands, capability declarations, transition tables and documents that
count them are each held by one source, with consistency tests binding every second rendering.
A change that touches a bound pair moves both in one commit, and the commit message names the
tests that bound it.

### VIII. The smallest complete change

Reuse what the tree already has (`tervin_core::binaries`, `LaunchConfig`, the Rules engine,
the Ledger, the board store) before adding anything. No abstraction, option or layer nobody
asked for. Finish every caller, test, fixture and document the change reaches. Every constant
carries its reason. Comments explain why, never what.

## Load-bearing invariants

Carried verbatim in intent from `CLAUDE.md`: per-frame state does not live in React; terminal
bytes never become JSON; panes are a tree; the Terminal surface is outside the `Suspense`
boundary; renderer fallback survives a GPU crash; unhandled keys reach the terminal; overlays
take the keyboard; a lost daemon connection is not an exit; PATH resolution is one
implementation (`tervin_core::binaries`) and `Unproven` is never collapsed into
`NotInstalled`; `LaunchConfig.env` empty values are removals; a task's progress has no
denominator unless it is the criteria the user wrote.

## Development workflow and quality gates

1. Spec first: `/speckit-specify`, `/speckit-clarify` where anything is `NEEDS CLARIFICATION`,
   `/speckit-plan` with its Constitution Check against the numerals above, `/speckit-tasks`,
   `/speckit-analyze`, then issues.
2. Work in a separate worktree and branch per task; never two editing agents in one worktree.
3. Before work is called done: `pnpm exec vitest run --maxWorkers=4`,
   `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm typecheck`, `cargo fmt`,
   `cargo clippy`. A count from a run without `--no-fail-fast` is not a measurement.
4. Review: the integrator reads the actual diff and every new file; an adversarial review is
   required for anything Principle IV names; agreement between agents is not proof.
5. `docs/superpowers/TODO.md` is updated in the same commit as the work it describes.

## Governance

This constitution summarizes `CLAUDE.md`, `docs/EXTENSIBILITY.md` and `SECURITY.md` and
cannot loosen them. An amendment states which principle changes, why, and which specs it
reopens, and bumps the version: MAJOR for a removed or redefined principle, MINOR for a new
one, PATCH for wording. Every `/speckit-plan` runs the Constitution Check and records any
violation with its justification in the plan's Complexity Tracking table.

**Version**: 1.0.0 | **Ratified**: 2026-11-03 | **Last Amended**: 2026-11-03
