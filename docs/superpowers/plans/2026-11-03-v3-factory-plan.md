# Tervin v3: the factory plan

Written 2026-11-03, rewritten 2026-11-04 after every spec was verified. Specs are spec-kit 1.3.0
features under `specs/NNN-*/spec.md`, checked against `.specify/memory/constitution.md`; each has
a GitHub issue titled `[NNN]`, and the umbrella issue `[000]` carries this plan. Phases 1-3 of the
v3 build are done (`docs/superpowers/TODO.md`); this plan finishes phases 4-8, closes the design
parity gap, and adds what the owner asked for on 2026-11-03: Muse as a third host, routing between
hosts, the owner's tools inside Tervin, and Tervin as the surface the whole factory runs from.

The evidence the specs rest on is in `docs/research/2026-11-03-factory/`: the goal every spec is
judged against (`goal.md`), the rulings binding on every spec (`controller-rulings.md`, cited in
the specs as "ruling N"), and one research file per host, tool and design surface.

## How the specs were checked

The owner's second request asked for the specs to solve the goal completely, to follow the design
to the T with no exceptions, the graph above all, and to say whether Utopia can be built locally.
So every spec was rewritten from the research, then read by an independent verifier that checked
each claim about the tree at `f4d0a10` by grep, opened every design line it cites, and fixed what
was false. All 33 needed fixes; none passed unchanged. The classes of fault, so a reader knows what
to distrust in a spec written the same way:

- **Cross-references to the wrong story.** The merge queue is 013 US2 and the pull request 013 US5;
  several specs had them swapped after 013 was rewritten.
- **Line numbers that drifted**, and a few claims that were false outright, such as a field that
  does not exist or a gate argued from a hook that cannot reach the place it was meant to guard.
- **Gates that could never pass.** The merge queue would have run review-voice against a pull
  request head Tervin never pushes, and would have read circuit-breaker's exit 0 as verified when
  it can mean "unverified, and the report says so". Both are corrected in 013, 020 and 022.
- **Designed elements with no requirement.** The graph dock was walked element by element against
  D:309-410 and D:836-1259; every view, node, flag, edge, filter, the inspector, the alert row and
  the timeline now has a requirement, its design line, the host field that feeds it and its honest
  form (010).
- **One board schema step claimed by seven specs.** A shipped step is never edited
  (`crates/tervin-work/src/store.rs:82`), so each spec now takes its own step, numbered with the
  next free `SCHEMA_VERSION` when it lands (012 FR-002 states the rule).

**Utopia can be built locally.** On 2026-11-03 `utopia-server` built from source in 4m12s once
`CARGO_PROFILE_RELEASE_STRIP=none` overrode a strip setting that breaks proc-macro loading on
macOS. Spec 024 runs it as a sidecar process with an explicit database URL and data directory, never
in-process. The binary starts on any arguments and migrates whatever database its default URL
reaches, so nothing launches it without those variables set and non-blank.

**One defect was found in the shipped tree.** When an ACP agent answers `initialize` with a
protocol version Tervin does not implement, `crates/agent-runtime/src/acp/mod.rs:449-460` logs a
note and carries on, and a permission request whose `rawInput` carries no `command` is assessed as
benign (`:1494-1504`). A version 2 agent, whose requests are shaped differently, would have its
commands classified Low. ACP v2 is a draft, so no agent in use today does this. Spec 033 US1 closes
the connection instead, and should land in wave 0 ahead of the rest of 033.

## Waves

Each wave leaves the tree green. Dependencies are the only ordering constraint; within a wave,
specs with disjoint files run in parallel in separate worktrees.

| Wave | Specs | Why this order | Depends on |
|---|---|---|---|
| 0 Factory foundation | 001 factory pipeline, 002 routing, 003 Muse runtime, 004 cross-host plugins, 027 Codex app-server, 028 handoff packet, 029 host hooks; 033 US1 | Three gated hosts, one packet and the pipeline everything after is built through | none |
| 1 Unblockers | 005 roles, 006 rules editing, 007 launch choices, 016 design parity, 032 decisions | Small, and each unblocks drawn surfaces | none |
| 2 Phase 4 | 008 isolation, 009 providers, 017 checkpoints | Finishes the launch modal and Runs | 007 |
| 3 Tools in | 018 orbit, 019 warden, 020 review-voice, 021 unknot, 022 circuit-breaker, 026 stack | The gates the factory loop runs | 001, 004, 006 |
| 4 Phase 5 | 010 graph dock, 011 overview and insights, 030 steer and routines | Needs roles and real events | 005, 028, 029 |
| 5 Phases 6-7 | 012 coordinator, 013 review in full, 023 forge, 031 arena | Multi-host maker-checker, merge queue | 002, 003, 005, 019-022, 027, 028 |
| 6 Phase 8 | 014 knowledge, 015 connect and identity, 024 utopia, 025 stint, 033 | Outbound connectors and protocol currency last | 013 |

Nothing is blocked. 017 was blocked on the meaning of a checkpoint; it is now a record per Block
and a rewind is a view, with what writes a checkpoint proposed in the spec.

## Who builds what

Per `~/.claude/CLAUDE.md` routing. Claude keeps architecture, security and integration
everywhere; a plan plus an adversarial Codex review precedes any change to Rules, the Ledger
seal, SQLite schemas, the IPC surface or shell-integration hooks (repository CLAUDE.md). Specs
carrying that obligation have the `needs-adversarial-review` label.

| Lead | Specs | Why |
|---|---|---|
| Claude | 001, 002, 003, 006, 008, 009, 012, 015, 017, 022, 027, 028, 029, 030, 031, 033 | New interfaces, protocol adapters, Rules, isolation, secrets, outbound network and approval paths |
| Codex | 005, 007, 016, 018, 019, 020, 021, 023, 024, 025, 026, 032 | Focused IPC and UI with explicit tests, and CLI or MCP readers with fixtures; Claude writes the plan and reviews |
| Muse Wonder Full | 004, 010, 011, 013, 014 | Substantial bounded implementation once Claude has settled the IPC shape |

## Work outside this repository

All but Stint, which the owner asked to leave alone.

| Repo | Change | Spec |
|---|---|---|
| orbit | Hook `args` fix; merge `feat/108-muse-reviewer` | 004, 018 |
| unknot | Hook `args` fix; `TERVIN_AGENT` treated as non-human | 004, 021 |
| claude-plugins | publish-guard hook `args` fix; per-host validation in CI; the README's stale orbit pin | 004 |
| review-voice | Agent Plugins manifest; skill twins for commands; `review --base` for a local diff; runner choice | 004, 020 |
| claude-stack | Agent Plugins manifest; graph update opt-in | 004, 026 |
| circuit-breaker | Agent Plugins manifest; the README says exit 3 where the code exits 0 | 004, 022 |
| warden | Push `tervin-reality` and `webdriver-engine`; `warden gate --json`; endpoint in agent output | 019 |
| stint | none | 025 |

## Decisions the owner holds

Each spec ends with its own "Decisions for the owner" and marks a blocking one inline with
`[NEEDS CLARIFICATION]`; the issue carries the `needs-clarification` label. Those that cross specs,
or reverse something the owner chose earlier, are here.

**Earlier choices the design overturns** (ruling 3, written to the design now, reversible):

1. The five-tab row goes; the design draws none (016).
2. The rail is the design's ten; History and Debug are reached from the palette (016).
3. The composer is one 44px row where Enter sends, with ⌘⏎ kept as a second chord; profile, role and
   isolation move into the launch modal (016, 028).

**Settled by a ruling, for the owner to confirm:**

4. `CLAUDE.md` stays canonical and the untracked `AGENTS.md` becomes a short pointer to it with the
   Codex and Muse specifics; the find-and-replace copy is deleted (ruling 10, 004 US5).
5. The gutter timestamps stay on the left, the owner's 2026-09 choice.

**Open, and each blocks the spec named:**

6. **Consent for file contents (014).** Embeddings and MCP passages send file contents to a model,
   which the "nothing the user did not attach" rule and `SECURITY.md` forbid even for a local
   endpoint. Amend the rule for an explicit per-project opt-in, or drop both features.
7. **A listening port (015).** OIDC sign-in needs a loopback listener, and `SECURITY.md` promises
   none.
8. **Approving from the control socket (030).** An agent runs as the same user as `tervin ctl`, so
   an `allow_once` answered there could be an agent approving itself. **Decided 2026-11-07: allow,
   but only after a confirmation an agent cannot give** (Touch ID or the window), designed and
   reviewed as its own change before US3 grants anything; until then the socket stays deny-only.
9. **Stint's answers (025, 032).** They stay in Stint and get no decision record, an exception to
   ruling 14's single Open-question row.
10. **Whether a person's tick counts as Met (019, 023).** 019 says no, 023 and 001 say yes; the
    recommendation is yes, amending 019.
11. **Where the handoff packet is read (028).** The launch modal in every path, unless the composer
    is to keep a reading surface the design does not draw.
12. **Warden through its CLI or its SQLite store (019).**
13. **Role instructions written into the prompt (005)**, which overturns 2026-09 ruling R14, and
    one colour per Role instead of two.
14. **The ACP version Tervin asks for (033)**, and whether every ACP agent drops to Partial until
    a session on this machine has answered a request. **Decided 2026-11-07: all three, in order.**
    Tervin keeps asking for version 1 today; a per-agent protocol choice in Settings (US3) comes
    next; then version 2 support (US2) behind it, chosen per agent, its gate described as covering
    only what the agent asks about.

**The design file itself** has defects the specs build around rather than copy: values its script
computes and never binds, copy that states something false, and states it never draws. They are
listed in `docs/research/2026-11-03-design-defects.md` for the owner to fix in Claude Design, with
the design gaps each spec composes from the component sheet in the meantime.

## Verification for every spec

`pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`,
`pnpm typecheck`, `cargo fmt`, `cargo clippy`; the spec's own success criteria; per-host
validators for plugin work. A spec is done when its issue's checklist is ticked from evidence and
`docs/superpowers/TODO.md` says so in the same commit.
