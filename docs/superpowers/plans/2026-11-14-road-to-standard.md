# The road from here to a standard agentic coding environment

Written 2026-11-14 on `v3-p4-models` at `c1a352a` plus 77 uncommitted paths. Owner's ask: know what
is still unbuilt, research what the leading tools ship, make Tervin extensible enough to carry
SCF and the claude-stack tools, and turn the whole into specs, issues, a goal and a loop.

Three surveys feed this, each run on 2026-11-14 and each with its own "not read" list:

- **The tree.** The v3 design's build phases (`docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md`
  §14, lines 399 to 422), `docs/superpowers/TODO.md`, all 37 directories under `specs/`, and the
  November plans.
- **The market.** Vendor documentation and changelogs for cmux, Warp, Cursor, Antigravity, Zed,
  Claude Code, Codex, Conductor, Paradev (was Superset), Wave, Ghostty, kitty, iTerm2, Windsurf, Amp,
  Factory, Devin, four orchestrators, and the MCP, ACP, A2A, AGENTS.md and Agent Skills
  specifications. Claims marked unverified there stay unverified here.
- **The neighbours.** `../forge` and `../claude-stack`, read for what a host must offer them.

## Where Tervin stands

**What no surveyed product documents having together:** a gate and an audit ledger that sit between
the terminal and agents from several vendors, with a work model (Spec, Task, Run, verdict) on top.
Hosting many vendors' agents is common (cmux, Warp, Conductor, Paradev, Zed). A vendor-neutral
policy plane that can deny is not. That is the position to build out from, and every item below is
judged by whether it widens the gate's reach or makes the work model the place work lands.

**What is built.** Phases 1 to 3 of the v3 design: the design system and shell, the work model,
the board, Specs, Runs, worktree launches, verdicts. Ten of twelve surfaces. Since 2026-11-14 and
uncommitted: pane attention (spec 036), the quick terminal (035), a browser preview in its own
process (034 US1 and US2), ten of the 23 audit fixes (037).

**What is not.** Phases 4 to 8. Every spec from 001 to 033 is Draft; 027 to 033 have task lists
with 298 open tasks; 001 to 026 have a `spec.md` and nothing else.

## The gaps, in one table

Size: S days, M one to three weeks, L one to two months, XL a quarter. "Spec" is where it is
written; **new** means no spec covered it before today.

| # | Capability | Who ships it | Spec | Size |
|---|---|---|---|---|
| 1 | A browser an agent can drive to check its own work, each action gated | cmux, Cursor, Claude Desktop, Antigravity, Codex | 034 US3, **044** | L |
| 2 | Agent Skills as a first-class object: found, listed, attached, consented | eleven products; agentskills.io | **038** | M |
| 3 | Every host's hooks wired to Tervin Rules | Claude Code, Cursor, Codex, Antigravity, Windsurf, Factory | 029 | L |
| 4 | Approvals answered away from the desk, with the channel named in the ledger | Claude Code, cmux, Warp, Cursor, Amp, iTerm2 | 030 US3 | L |
| 5 | Launches on a schedule or an event | Cursor, Claude Code, Codex, Warp, Devin, Factory | 030 US2, 012 | L |
| 6 | Work that survives the laptop closing, on a host the owner brings | Cursor, Claude Code, Codex, Warp, Amp, Devin | **045** | L |
| 7 | The pull-request loop: open, CI, review threads, back to the agent | Conductor, Claude Desktop, Cursor | 013, **043** | M to L |
| 8 | Outside reviewers run on a Run's diff, findings drawn on hunks | Cursor Bugbot, Claude Code Review, Devin Review | 020, **043** | M |
| 9 | A review comment on a line, sent to the agent | Claude Desktop, Warp, Conductor, vibe-kanban | **043** | S to M |
| 10 | Program status from the terminal itself (OSC 7501) | kitty 0.50.0, libghostty 1.4.0 | **039** | S |
| 11 | A control surface that can act, every verb through Rules | cmux, Paradev, kitty, iTerm2, Warp | **040** | M |
| 12 | Who spawned whom, drawn | cmux, Claude Code, Warp, Devin, Gas Town | 010, 012 | L |
| 13 | ACP v2, the ACP registry, MCP 2026-07-28 | Zed, Warp, Claude Code | 033 | M |
| 14 | MCP elicitation and tasks drawn by the host | the MCP 2026-07-28 specification | 033, **041** | M |
| 15 | Plugin bundles inspected and consented, never run | Claude Code, Cursor, Codex, Antigravity, Factory | 004 | M |
| 16 | Best of N | Windsurf; Cursor (unverified) | 031 | M |
| 17 | Checkpoints and rewind | Claude Code, Warp | 017 | M |
| 18 | A sandbox around what an agent's command can touch | Claude Code, Antigravity, Factory | 008 | L |
| 19 | An agent's conversation resumed after a restart | cmux, Zed | 027 US4, 045 | M |
| 20 | Issues in, status out | Cursor, Codex, Factory, Warp, Conductor, Devin | 015, 001 | M |
| 21 | Overview and Insights, cost across vendors | Claude Code, Factory | 011 | M |
| 22 | Memory and knowledge | Devin, Claude Code, Codex, Windsurf | 014 | M |
| 23 | Shared policy for a team | Claude Code, Cursor, Warp, Amp, Factory | 015 | XL |
| 24 | Linux and Windows | Warp, Wave, Zed, Cursor, Codex | none | XL |
| 25 | A signed build that updates itself, on a data format that holds | everyone | **046** | M |
| 26 | Sidecar processes and panels Tervin draws from their data | Antigravity sidecars, Amp plugins, cmux sidebar | **041** | M |
| 27 | SCF connected: its board, runs and approvals read and drawn as SCF's | SCF's own bridge design | 023 (stale), **042** | M |
| 28 | The owner's own tools: Orbit, Warden, Review Voice, Unknot, Circuit Breaker, Utopia, Stint, stack | n/a | 018 to 026 | L in total |

Left out on purpose: desktop computer use and voice. Both ship elsewhere, both are far from a
terminal's centre, and the first cannot yet be gated honestly.

## Extensibility without a plugin API

`docs/EXTENSIBILITY.md` refuses in-process plugins permanently and sets the bar a revisit must
clear: "a post-1.0 surface somebody is prepared to keep stable; execution outside the process; every
action through the same Rules gate as `tervin ctl`, with the same audit attribution; and no
plugin-drawn chrome inside Tervin's window." Nothing below asks for that bar to move. Each is a
way in that already has a shipped precedent and keeps third-party code out of Tervin's process.

| Way in | What Tervin does | Precedent | Spec |
|---|---|---|---|
| Files | Reads `SKILL.md` folders, `AGENTS.md`, plugin bundles; lists, diffs, records consent over the bytes. The agent's host executes. | `.tervin/` and its SHA-256 consent | 038, 004 |
| Protocol peers | ACP agents from the registry, MCP servers handed to them | Zed dropped extension agents for the registry | 033 |
| Hooks | Tervin as the hook handler for each host | spec 029 | 029 |
| A control surface that acts | More `ctl` verbs and MCP tools, each classified, audited and deniable | cmux's socket, with a gate cmux lacks | 040 |
| Sidecars | A declared process Tervin starts and restarts, speaking to the control socket as a named actor | Antigravity `sidecar.json`, Amp's Bun plugins | 041 |
| Contributions Tervin draws | A small fixed vocabulary (status, badge, list row, form, finding on a hunk) sent as data and drawn by Tervin | cmux sidebar pills, MCP form elicitation | 041 |
| Review pipelines | A command or MCP tool given a diff, returning findings | Bugbot and its peers | 043 |
| Channels | An MCP server that relays approvals, the channel named in the ledger | Claude Code channels | 030 |

**Tervin is an MCP client of one server and no other**: the person's own `proofmesh mcp`, over
stdio, through read tools it names in code (the owner's decision of 2026-12-10, below). So a
contribution or a review that comes from any other MCP server arrives through an agent's host, and
specs 041 and 043 say so; a second server is a separate decision with its own outbound row.

**MCP Apps is a decision and not a default.** It is a server's HTML in an iframe. Drawn in the main
window it breaks "Tervin draws every pixel"; the only form consistent with the rule is to show it in
the separate preview process, labelled as the server's, or to decline and say so.

### SCF and claude-stack through those ways in

**Forge is now Swarm Code Factory (SCF).** The owner renamed it on 2026-11-15: `swarm-code-factory` for the repository, chart and images, `scf_*` Python packages, `@scf/web`, and `scf-cli` with the old command names still working. This plan says SCF. Paths under `../forge`, `forge-cli`, `forge.cli/v1` and the `FORGE_*` variables are left as they were read on 2026-11-14, because the sibling folder had not moved and the owner's table does not say what the wire names become.

SCF calls itself the system of record and names Tervin its desktop face, by protocol only
(`../forge/docs/architecture/adr/0002`, `0015`). Three of its six seams are on its main branch (`e6d8f22` and `491e4c1`, checked 2026-11-14): an
MCP server at `POST /mcp`, `forge-cli board|specs|approvals|runs --json` (envelope `forge.cli/v1`,
`enforceable: false`), and run events as server-sent events whose names were taken from Tervin's
own vocabulary. Approval push exists only on two unmerged branches; the runner protocol and the
ACP shim are drafts. Tervin's spec 023 predated all of it and said SCF has no event stream; it was revised on
2026-11-14 against SCF `b178e7d` and now covers Tervin with SCF absent, with 042 for SCF
connected.

claude-stack is one Claude Code plugin (`stack` 0.5.0) and five scripts, with no daemon and no
port. Its scriptable seam is `stack-partner` (state directory with `packet.md`, `events.jsonl`,
`last.json`; two JSON schemas; exit codes 0 to 7). Its heavy work is Orbit's, which Tervin spec 018
already describes. Spec 026 was written against stack 0.2.0 and was revised on 2026-11-14 against 0.5.0: partner runs
are its stories 5 to 8. One thing it found blocks them: `STACK_PARTNERS` lives in a Claude config's
`settings.json`, which a process Tervin starts does not inherit, so the wrapper would refuse.

| Seam | What Tervin adds | Spec |
|---|---|---|
| SCF reads | Spawn `forge-cli … --json`, draw rows as SCF's and observed | 042 |
| A SCF run as a Thread | Follow the event stream; `gated` is drawn "gated by SCF", never by Tervin. A new outbound row in `nothing_leaves_this_machine.rs` | 042 |
| SCF's MCP server for agents | Not free, though SCF's bridge design says it is: `mcp.json` entries are stdio only and carry values, not variable names (`crates/agent-runtime/src/mcp.rs`), and SCF serves HTTP | 042 |
| SCF approvals, and a run started from a Task | One person's press each, sent once, with SCF deciding and enforcing; decided by the owner on 2026-12-24 (`specs/scf-act-042/plan.md`) | 042 US4 |
| Orbit runs | As 018 says; started by the person | 018 |
| Partner runs | `stack-partner` as a gated process, its worktree a Task branch, `last.json` as self-reported findings | 026 |
| Stack health | `stack-doctor` output and `graphify-out/` state in Settings | 026 |
| Review lanes | One findings shape for 020, 026 and 043 | 043 |

## The order

Each wave ends in a tree that passes the four gates in `CLAUDE.md`. A wave's items are independent
of one another unless a line says otherwise.

| Wave | What | Specs | Why here |
|---|---|---|---|
| 0 | Land what exists: commit the 77 paths by concern; the three owed reviews; see the quick terminal, a banner and the preview on screen | 034 to 037; R1, C1, C2 | Nothing else should stack on unreviewed work |
| 1 | v3 phase 4: models, providers and keys, effort at every launch, container isolation | 007, 009, 008 | The branch is named for it and none of it exists |
| 2 | v3 phase 5: the graph's host feed, Overview, Insights, stat chips | 010, 011 | The two surfaces that still say "not built" |
| 3 | The gate's reach: finish the Codex app-server, host hooks, protocol currency, Muse, program status, the rest of the audit | 027, 029, 033, 003, 039, 037 | The gate is the product and is only as wide as the hosts it covers |
| 4 | The factory loop: coordinator and dispatch, steer, routines, remote answers, arena, decisions, checkpoints, the pipeline | 012, 030, 031, 032, 017, 001, 002, 005, 006 | Work that starts and finishes without a person at the desk |
| 5 | Review in full, and the loop to a merged pull request | 013, 043, 020 | Review is the scarce resource once agents write the code |
| 6 | Ways in: skills, a control surface that acts, sidecars and drawn contributions, plugin bundles, SCF, Orbit and the other neighbours | 038, 040, 041, 004, 042, 018, 019, 021, 022, 024, 025, 026 | Needs wave 3's gate and wave 5's findings shape |
| 7 | The browser an agent drives | 034 US3, 044 | Needs wave 6's control surface |
| 8 | Knowledge and memory, connectors, identity, a Task on another host, distribution, design parity | 014, 015, 045, 046, 016, 023 | Each needs an owner decision recorded below |

Linux and Windows are not in a wave. They are a quarter each and nothing above depends on them.

## Decisions only the owner can make

Carried from `2026-11-03-v3-factory-plan.md`, still open: 6 (consent for file contents, blocks 014),
7 (a loopback listener, blocks 015), 9, 10, 11, 12, 13. New today:

1. MCP Apps: in the preview process, or declined.
2. Whether Tervin may hold a SCF token and make the outbound calls of spec 042, or only read
   through `forge-cli`.
3. Whether an agent may drive the browser at all (044), given cmux's own issue rates a cookie
   import an agent can consent to as high risk. This plan says yes for loopback pages, each action
   through Rules, no import ever.
4. Whether to publish a signed build (046). The repository is private and the installers were
   removed on purpose on 2026-09-01.
5. The Codex adversarial review that `CLAUDE.md` requires before the rules engine, the ledger's
   seal, the SQLite schema, the IPC surface or the shell hooks change. The call was declined twice
   on 2026-11-14. Waves 1 to 8 touch one of those five in almost every spec, so this is the gate on
   the loop below.

### Decided by the owner on 2026-12-24

| Question | Answer |
|---|---|
| What Tervin may send to SCF | The person's approvals, a Task's text, and a run's events, code changes and results, to the SCF server set in Settings. It replaces "reads and the event stream only" below, and settles 042 T023 and 023 T035. Answering and starting are `specs/scf-act-042/plan.md`; running SCF's work on this machine is `specs/scf-runner-328/plan.md` |

### Decided by the owner on 2026-11-14

| Question | Answer |
|---|---|
| How adversarial reviews run | Read-only Codex is allowed for this project (`codex exec --sandbox read-only`), so a review no longer waits on the owner |
| Pushing and pull requests | Each wave's branch is pushed and opened as one pull request, merged when its checks are green and no review is owed. Needs `gh auth login` |
| A public design system | Wait: the owner takes a brief to Claude design first and decides the component system from what comes back. No migration is planned until then |
| Container isolation (008) | The owner will install Docker. Also asked: Kubernetes, agents in pods, as part of the SCF work. Written as its own spec, 047, since it needs a cluster to observe and a different launch path |
| Where a plan may be saved | Inside the project, or under the one plans directory the plan was recorded under. Not every configured profile's directory |
| The handoff edge | Spec 010 owns it |
| SCF access (new decision 2) | `forge-cli` for reads and SCF's event stream for a run, the token named by an environment variable and never stored. One new outbound row |
| A browser agents drive (new decision 3) | Yes, loopback only, every action through Rules and the ledger, no import, no typing into a password field |
| MCP Apps (new decision 1) | Shown in the separate preview process only, labelled as the server's content and never as Tervin's. Spec 041 carries it |
| A signed build (new decision 4) | Not yet. Spec 046 keeps only its two stories that stand without publishing: the statement of stable formats with a migration test per older schema, and an older build refusing a newer database |
| Consent for file contents (carried decision 6, spec 014) | Indexing is switched on per project. Text search is offline. Embeddings come from a model on this machine, or from a remote embedder the owner names per project behind a consent sheet that lists the folders sent. That remote case is a new outbound row carrying file contents |
| A loopback listener (carried decision 7, spec 015) | Yes, only during a sign-in: opened on 127.0.0.1 when the person starts one, one callback with a one-time code, then closed |
| A remote or pod agent with Tervin disconnected (045, 047) | The person configures it per host: wait for an answer, a standing deny-only policy, or pause the run. The owner named no default; this plan assumes "wait", the one that cannot run an unapproved command |
| Role instructions in the prompt (carried decision 13, spec 005) | Yes, and the launch preview shows the whole composed prompt |
| The control socket's access mode (040) | One rule for every verb, the nine existing ones included: processes started in a Tervin pane by default, widened in Settings. Scripts run from outside need the wider setting |
| `STACK_PARTNERS` (026) | From the login shell. Tervin passes its environment through and never sets or widens it |
| Google's key (009 T016) | `GEMINI_API_KEY` |
| Warden's data (carried decision 12, spec 019) | Through the `warden` CLI |
| A criterion ticked by hand (carried decision 10) | Counts as Met, drawn as marked by the person and never as proved by a check |
| `fleet_events_since` (010 T005) | Not built; the existing reads serve the relaunch case |

### Decided by the owner on 2026-11-15

| Question | Answer |
|---|---|
| The redesign (spec 048) | Approved. Built in `../tervin-redesign` on `redesign-shadcn`; each phase is committed locally once it passes its checks, and nothing is pushed until the owner says |
| Command cards | Full DOM cards, so output folds and an agent's steps nest as the design draws them. It is its own spec, 049, built after the rest of the redesign; until then phase 3 restyles today's cards |
| Keys that answer an approval | Cmd+Return and Cmd+. after a review has passed, only for the approval in the focused pane. Buttons until then |
| Cmd+K | Opens the palette everywhere. Clearing the terminal moves to Shift+Cmd+K |
| Features the design does not draw | Kept and opened from the palette: the quick terminal, the graph dock, the Threads column, prompt history search, the ledger's verification view |
| The terminal in the light theme | Light. It is the darkest surface in the dark theme only |
| Settings' Account section | Left out. Tervin has no account |
| Usage (Insights) | Hidden until it is built |
| Everyday shell the stricter classifier asks about (#165) | Read properly: classify what a function body, a trap, an alias or a substitution runs, and ask only when that is risky. Goes through the review |
| The program-status feature query (039) | Answered, after a review of the reply |
| A remote or pod agent with Tervin disconnected | Default "wait"; configurable per host |
| A container's network (008 T001) | Open, and the preview says "network: bridge, egress open" |

### Decided by the owner on 2026-12-10

| Question | Answer |
|---|---|
| May Tervin be an MCP client (#341) | Yes, of one named, local, stdio server: `proofmesh mcp`, read tools only, answers drawn as Proofmesh's with the snapshot's commit. Built in `tervin-app/src/proofmesh.rs`; #342 and #344 are what ask it |

Still open, with the default each plan builds on: carried decisions 9 (Stint's answers) and 11 (where
a handoff packet is read); spec 008's five launch defaults (T001 to T004, T007); spec 007 T001;
spec 011 T002 to T007; spec 010 T001 to T003 and T006 to T008.

## Issues

`gh` was not signed in on 2026-11-14. Issues #96 to #129 already track specs 001 to 033 under
umbrella #122. To file once signed in: the 41 drafts in `2026-11-14-open-work-issues.md`, one issue
per new spec 038 to 046, one per wave as a milestone, and the two stale-spec rewrites (023, 026).

## The goal

For `/orbit:run`, which a person starts:

> Bring Tervin to the end of wave 8 of `docs/superpowers/plans/2026-11-14-road-to-standard.md`.
> Done when: (1) every spec named in the wave table has `plan.md` and `tasks.md` and no unticked
> task that is not marked blocked with its reason; (2) `pnpm exec vitest run --maxWorkers=4`,
> `cargo test --workspace --no-fail-fast`, `pnpm lint` and `pnpm typecheck` pass on the result;
> (3) no surface is in `UNBUILT`; (4) every capability row that is `Supported` names what was
> observed; (5) each change to the rules engine, the ledger's seal, the SQLite schema, the IPC
> surface or the shell hooks has a plan and a recorded adversarial review; (6) each wave is its own
> series of commits, one concern each.

## The loop

One pass: take the first spec in the lowest unfinished wave; if it has no `plan.md` and `tasks.md`,
write them (`speckit-plan`, `speckit-tasks`); if its next task touches one of the five protected
areas and no review is on record, stop and say so; otherwise build the next task test-first, run
the four gates, tick it, and record what was not observed. A pass never commits or pushes unless
the owner has said so for that wave.

## What this document did not check

Specs 001 to 026 were read by title, status and story headings only. The market survey could not
fetch the Codex app-server, browser and computer-use pages, Conductor's API page or the MCP Registry
docs. SCF's package sources, its worker and its web app were not read. Sizes are estimates.
