# Implementation Plan: Unknot inside Tervin

**Branch**: `021-unknot` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/021-unknot/spec.md`, checked against the tree at `2336885` (`plans-018-022`) and
against Unknot 0.3.3 as installed on this machine.

## Summary

Tervin reads Unknot through its CLI, one short-lived process per question, and never through its
daemon or its MCP server from Tervin's side. A new `crates/tervin-app/src/unknot.rs` spawns `unknot
... --json` through `tervin_core::binaries` and parses the JSON or the error envelope. Five reads and
one write cross IPC: the map's status and version, a path's importers with provenance (US1), hubs and
cycles, `explain`, and `diagnose` on a person's press (US3), a campaign's slices (US4); the one write
is a new `.tervin/specs/<CMP-id>.md` (US4). Separately, every Thread Tervin launches carries
`TERVIN_AGENT=<runtime id>` in its environment (US2), a marker Unknot can read once Unknot itself
changes, which is outside this repository.

Nothing Unknot says changes a gate. The reach rows sit beside the blast radius and leave the risk,
the reach labels and the widenings byte-identical (FR-002). The interface tasks land on spec 048's
screens: the inline approval card (phase 3), Board and Agents (phase 4), Review (phase 5), History
and Settings (phase 6), and Usage once spec 011 builds it.

Protected, each covered by one `review-gate.md` (T003): the IPC commands (`unknot_status`,
`unknot_reach`, `unknot_architecture`, `unknot_explain`, `unknot_diagnose`, `unknot_campaign`,
`unknot_campaign_spec`, `unknot_bundle`), and a new writer of sealed Run rows (FR-007, `append_run`
with `Actor::External { tool: "unknot" }`). No SQLite schema step, no rules-engine change, no shell
hook, no outbound network call: Unknot is a local subprocess.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the approval card, the
Agents waiting card, Review, the Specs view, the Board card and the Usage panel.

**Primary Dependencies**: none new. Unknot is an outside process: `node` 22.13 or newer
(`package.json` `engines.node: ">=22.13"`; this machine has `v26.13.1`).

**Storage**: none new. A slice Task is recognised by its body's first line, `From Unknot slice
<id> of <CMP-id>`, written when the plan gate files it, so no column is added. The plan id
`unknot:<CMP-id>` uses the existing `plan_approvals` path of `plan_gate_approve`.

**Testing**: `crates/tervin-app/tests/unknot_reach.rs` and `unknot_campaign.rs` against the real
`unknot` binary on a temporary repository, returning early and naming the `Located` arm when the
binary does not resolve or `node` is older than 22.13; `crates/agent-runtime/src/runtime.rs` for
the marker through `apply_env` and `/bin/sh`; `crates/agent-runtime/tests/acp_session.rs` for
`unknot-mcp` in `mcp.json`; dom tests for every surface. The proof bundle cannot be produced
without a person signing `unknot approve` at a terminal, so its test is gated behind
`TERVIN_UNKNOT_BUNDLE=<path to a real .unknot/runs/<id>>`.

**Constraints**: Tervin never runs `accept`, `reject`, `approve`, `attest`, `keys`, `config`, `run`,
`apply`, `verify`, `rollback`, `lane`, `gc`, `cli`, `backup`, `daemon` or `policy` (FR-005), held by
a source scan; `diagnose` runs only from its button, because it records a run in `.unknot/`; Tervin
writes nothing under `.unknot/`; every Unknot row names the version and mapped commit (FR-004); a
stale map is labelled stale; `TERVIN_AGENT` is described as a marker and never as a boundary.

**Scale/Scope**: one new module, edits to `runtime.rs`, `commands.rs` (`thread_start`) and
`work.rs` (`attempt_launch`, a new Spec file route), five surfaces, `docs/ARCHITECTURE.md` and
`docs/AGENTS.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every Unknot row says "per unknot <version> at <commit>"; stale is drawn stale; `NotInstalled` and `Unproven` are two sentences; `TERVIN_AGENT` is a marker, and nothing says an agent "cannot" pass Unknot's check; bundle lines are Unknot's and never Tervin's `TestSummary`. |
| II Real-thing testing | Pass | The real `unknot` 0.3.3 on a real temporary repository with a real `map`; a real `/bin/sh` child for the marker; the bundle test is gated and says why. |
| III Consent | Pass | Accept, Reject and Approve are a pane fill that does not run; Tervin never edits `.unknot/config.yaml`. |
| IV Gate integrity | Pass with required review | Eight IPC commands and a sealed-row writer: T003 before every `[REVIEW]` task. The rules engine, `PermissionRequest` and the arbiter are not touched. |
| VII One list | Pass | Binaries resolve through `binaries::locate` and `spawn_name`; the verbs Tervin may run are one table in `unknot.rs`. |
| VIII Smallest change | Pass | Chips read `unknot status --json`'s `slices` in one spawn rather than `unknot slice` per card; no schema step. |

## Spec claims checked against the tree

Verified by symbol at `2336885`: `blast_radius` computed only for `ActionKind::Command`
(`crates/rules-engine/src/policy.rs:618-620`); `PermissionRequest.blast` (`policy.rs:378`);
`every_reach_has_a_phrase_and_none_of_them_is_a_verdict` (`blast.rs:630`); "It reaches" and
`approval-blast-paths` in `ui/src/components/ApprovalSheet.tsx`; the inbox reading `request.blast`
(`ui/src/surfaces/agents/useAgents.ts:86`); `LaunchConfig.env` and `with_port` writing `PORT` and
`TERVIN_PORT` (`crates/agent-runtime/src/runtime.rs:298`, `:355-357`); `TERVIN_AGENT` and the word
`unknot` appear nowhere in `crates/` or `ui/src`; `HOOK_TIMEOUT_SECS = 5`
(`crates/agent-runtime/src/claude/hooks.rs:56`); `binaries::locate` (`:232`), `spawn_name`
(`:282`), `run_briefly` (`:509`), `run_briefly_for_status` (`:529`); `ThreadPlacement::Isolated` and
`Shared { path, reason }` (`crates/tervin-app/src/commands.rs:3841-3843`); `spec_save` (`work.rs:992`),
`plan_gate_approve` (`:1133`), `spec_file` (`:1885`), `save_spec_text` (`:2266`), `task_launch`
(`:4087`); `Actor::External { tool }` (`crates/block-engine/src/run.rs:68`), `append_run`
(`crates/block-engine/src/store.rs:1901`), "(self-reported)" (`ui/src/surfaces/runs/useRuns.ts:17`);
`MoveActor` with `Person`, `SpecApproval`, `Verdict`, `Agent` (`crates/tervin-work/src/model.rs:210`);
`mcp.json` for ACP only (`crates/agent-runtime/src/mcp.rs`); Insights in `UNBUILT`
(`ui/src/components/UnbuiltSurface.tsx:56`).

### Unknot's interface, read on this machine

Read on 2026-11-15 from the Claude Code plugin cache,
`~/.claude-work/plugins/cache/quintinbotes/unknot/0.3.3/` (`unknot --version` prints `0.3.3`;
`package.json` version `0.3.3`). The cache is not a git checkout, so no commit could be read. `which
unknot` finds `.../unknot/0.3.3/bin/unknot` only because Claude Code puts the plugin's `bin/` on PATH;
there is no `~/.local/bin/unknot` shim and no `~/Projects/unknot` checkout. Only `--version`,
`--help` and `graph --help` were run; everything else below is from the source.

| Spec claim | As read | Source |
|---|---|---|
| `--json` after positionals | `json` is a switch and may appear anywhere | `runtime/cli/util.mjs` `SWITCHES`, `parseArgs` |
| Error envelope `{"error":{code,class,message,run_id,slice_id,retryable,details}}` | Correct, on stdout with `--json`, otherwise one line on stderr | `runtime/cli/main.mjs:88-90`; `runtime/core/errors.mjs:42-51` |
| Exits 0 to 4, 3 for `UK_POLICY_DENIED` or `UK_APPROVAL_REQUIRED` | Correct; 2 is an unknown command or subcommand; 4 is `audit verify` and `backup verify` only | `main.mjs:61-64,92`; `docs/commands.md` "Exit codes" |
| Output redacted | Correct, `[REDACTED:<kind>]` | `util.mjs` `output`; `docs/commands.md` |
| `graph neighbourhood <path> --depth N --type T --json` returns `{roots, depth, nodes:[{id,type}], edges, edge_count, capped}` | Correct; `edges` items are `{type, from, to}` and are cut at `--limit` (default 50) while `edge_count` is the full count; `capped` is the node cap only; `--depth` is at most 3; a path the map does not hold is `UK_SCHEMA_INVALID` "no such node", exit 1 | `runtime/cli/commands/graph.mjs:221-237,75` |
| `graph node <id>` prints JSON with `provenance: [{source_type, source_ref, extractor, confidence}]`, and the text `no node <id>` otherwise | Correct, and the miss is plain text with exit 0 even under `--json` | `graph.mjs:102-108` |
| `graph hubs --json` ranks `IMPORTS` fan-in, `--limit` default 50 | Correct; the JSON carries `edge_type`, `fan_in` and `fan_out` as `[{id, n}]`; the limit is capped at 200 | `graph.mjs:206-219` |
| `graph cycles --json` is `{size, members, cycles, cycles_truncated, cut}` | Correct, an array of those per component | `graph.mjs:159-186` |
| `diagnose --json` returns `findings[]` with `id`, `priority.score`, `risk`, `kind`, `title` | Correct, beside `stats` and `errors`; at most `--limit` (default 25); it starts and ends a run | `runtime/cli/commands/diagnose.mjs:7-15`; `util.mjs` `withRun` |
| `explain <F-id> --json` answers ten questions | Correct: keys `1_what` to `10_uncertainty`, then `alternatives`, `pattern_fit`, `priority`, `measurements`, `thresholds`, `decisions`; always JSON | `runtime/cli/commands/explain.mjs:31-48` |
| `status --json` reports `graph.{mapped_commit, head, stale}` | Correct, plus `slices: [{id, campaign_id, state, risk, updated_at}]` and `active_run` | `runtime/cli/commands/status.mjs:51-66` |
| The header reads "per unknot <version>" from `status --json` | Wrong: `status` carries no version; it is a second spawn, `unknot --version` | `status.mjs`; `main.mjs:55-59` |
| Human-only verbs refuse unless a TTY and the two Claude variables are unset | Correct; also `cli install|uninstall`, `policy keygen|sign`, `gc --shred` | `util.mjs` `requireHumanTTY`; `docs/commands.md` |
| `accept` from a non-human outside a person's run: exit 3, `policy: decision.human_only` | Correct | `runtime/cli/commands/decide.mjs` |
| `currentActor` reads `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT` | Correct; `TERVIN_AGENT` is not read by 0.3.3 | `util.mjs` `currentActor` |
| `plan --proposal <file>.json` needs mode `plan` | Correct, and `plan` is the default mode and the cap for an unaccepted config, so a fixture needs no `config accept` | `runtime/cli/commands/plan.mjs:39`; `runtime/policy/defaults.mjs`; `runtime/policy/config.mjs:129` |
| `plan show <CMP-id> --json` in the campaign's slice order | It returns `{campaign, slices}` with slices `ORDER BY id`; the campaign body has `objective`, `selected`, `alternatives`, `rationale` | `plan.mjs:13-23`; `runtime/plan/campaign.mjs:226` |
| Slice ids `UK-`, `UK-DB-`, `UK-INFRA-`; a planned slice is `AWAITING_APPROVAL` | Correct | `campaign.mjs` `createSlice` |
| Bundle at `.unknot/runs/<run-id>/` with `diff.patch`, `verification.json`, `uncertainties.md`, `recovery.md` | Correct; `verification.json` obligations are `{id, kind, status, evidence, human, description}` | `runtime/verify/bundle.mjs:67-112` |
| `UK_WORKSPACE_UNACCEPTED` is the project's config not accepted | Wrong: only `unknot workspace` raises it; an unaccepted project config is a `notice` and plan-mode defaults | `runtime/cli/commands/workspace.mjs:33`; `config.mjs:115-129` |
| `unknot-mcp` read-only except `submit_handoff`; project from `CLAUDE_PROJECT_DIR` or cwd | Correct | `runtime/mcp/tools.mjs:1-3`; `runtime/mcp/server.mjs` `makeProjects` |
| `hooks/hooks.json` uses exec-form `args` | Correct in 0.3.3 (spec 004's concern) | `hooks/hooks.json` |
| `--cwd <dir>` | Exists and is what Tervin passes instead of relying on the child's cwd | `docs/commands.md` flags table; `commands/_shared.mjs` |

### Already built

- **Nothing of this spec.** No `unknot.rs`, no `TERVIN_AGENT`, no Unknot row anywhere.
- **What it stands on is built**: the lexical blast radius and its rows, `binaries`, `LaunchConfig.env`
  with removals, the plan gate and `plan_gate_approve`, `append_run` and External actors drawn
  "(self-reported)", Review's file-level overlap line (`review.attribution.overlap`,
  `ui/src/surfaces/review/useChanges.ts:129-138`), `mcp.json` forwarding to ACP agents.

### Where the spec is wrong or stale

1. **`~/Projects/unknot` does not exist on this machine.** The only copy is the plugin cache 0.3.3,
   with no git metadata; the 0.4.0 `roadmap-1` branch the spec cites could not be read. The change
   the spec puts in Unknot (US2, `currentActor` reading `TERVIN_AGENT`) has no checkout to land in
   here (T016, T041).
2. **`unknot` is on PATH only inside Claude Code**, where the plugin's versioned `bin/` is prepended.
   A Tervin `.app` launched by launchd will see `NotInstalled`; the spec's remediation names a path
   that is gone, and `unknot cli install` is itself human-only (T040).
3. **The version is not in `status --json`.** It is `unknot --version`, a second spawn per read.
4. **`neighbourhood` has two caps, not one.** `capped` is the node cap; edges are cut at `--limit`
   (default 50) with `edge_count` the full count. "N shown, cut by Unknot's cap" covers both.
5. **A path absent from the map is an error, not an empty answer** (`UK_SCHEMA_INVALID`, exit 1),
   and `graph node` on a miss prints plain text with exit 0 under `--json`. Each needs its own row.
6. **`UK_WORKSPACE_UNACCEPTED` is the multi-repository workspace's**, not a project's config. The
   edge case's sentence applies to nothing `unknot.rs` runs; an unaccepted project config arrives as
   plan-mode defaults with no error.
7. **`run_briefly_for_status` returns `None` for a spawn failure and for a timeout alike**, and drops
   stderr. "did not answer in 10 s" is only honest if the caller measures the elapsed time itself.
8. **Line numbers moved**: the composer launch is in `thread_start` (`commands.rs:4701`,
   `LaunchConfig::new` at `:4806`, launch or resume at `:4831-4833`); the Task launch builds its
   config in `attempt_launch` (`work.rs:3832`, `with_port` at `:3986`); `task_launch` is at `:4087`.
9. **Insights is renamed Usage under spec 048 and hidden until built** (owner, 2026-11-15); spec 011
   T033 builds it. US3's panel waits on both (T039).
10. **The approval sheet becomes the inline `ApprovalCard`** (048 T048, phase 3), so US1's section
    lands there, not in `ApprovalSheet.tsx`.
11. **Claude's plugin state is stale in the spec** ("0.3.3, disabled" on 2026-11-03): this session's
    Claude config loads the Unknot plugin's MCP tools. `claude plugin list --json` was not re-run.
12. **US4 needs an IPC command the spec does not list**: reading the bundle (`unknot_bundle`), and
    reading a campaign's slices (`unknot_campaign`) to fill the plan gate's rows; and hubs and cycles
    need one (`unknot_architecture`). All three are in T003's review.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| "Reaches, per Unknot's map" under the named paths | `ApprovalCard` (048 T048) | 3 |
| The same section on the waiting card | Agents (048 T063) | 4 |
| "Plan from an Unknot campaign", proposed slice rows | Specs view inside Board (048 T061) | 4 |
| Slice state chip "<STATE> per unknot" | Board card (048 T060) | 4 |
| Unknot sub-rows under Changes and the overlap line; bundle rows; Verdict note | Review (048 phase 5) | 5 |
| "unknot (self-reported)" Run row | History, Runs (048 T022, T080) | 6 |
| Plugin row sentence on `TERVIN_AGENT` | Settings, one page (048 phase 6; spec 004 US3) | 6 |
| "Architecture, per Unknot" | Usage (spec 011 T033) | after 011 and 048 phase 6 |

## Open questions

Each with this plan's default:

- **Q1 (spec decision 1)** A slice Task's Thread placed `Shared` because `unknot apply start` makes
  its own worktree, or in Tervin's worktree? Default: `Shared` with the spec's reason. T037.
- **Q2 (spec decision 2)** Refuse Approve and merge on a slice Task until Unknot says `ACCEPTED`?
  Default: refuse, with the Verdict note's sentence. T038.
- **Q3 (new)** Where "Architecture, per Unknot" lives now that Insights is Usage and hidden until
  built. Default: Usage, after spec 011 T033; nothing is drawn before then. T039.
- **Q4 (new)** How Tervin finds `unknot` outside Claude Code, where the plugin's versioned `bin/` is
  not on PATH. Default: PATH through `binaries` only, never the plugin cache; the `NotInstalled`
  sentence says "unknot is not on PATH; from a terminal, run the plugin's `bin/unknot cli install`".
  T040.
- **Q5 (new)** The Unknot change (`TERVIN_AGENT` read beside `CLAUDECODE`) belongs to
  QuintinBotes/unknot, which is not checked out here. Default: the owner lands it there; until then
  SC-001's second half is unmet and `docs/AGENTS.md` says so. T041.
- **Q6 (new)** A slice Task in spec 001's pipeline: an `unknot` gate kind, or a `tool` gate whose
  exit and first line are all Tervin reads? Default: a `tool` gate, drawn "reported". T035.
- **Q7 (new)** Expand every importer's provenance when the section opens (one `graph node` spawn
  each), or on the person's click? Default: on click. T036.

## Project Structure

### Documentation (this feature)

```text
specs/021-unknot/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T003
└── tasks.md
```

### Source Code (repository root)

```text
crates/tervin-app/src/unknot.rs          # NEW: the verb table, spawns, parsing, the eight commands
crates/tervin-app/src/{lib,commands,work}.rs   # registration; TERVIN_AGENT at both launch sites; the Spec file route
crates/agent-runtime/src/runtime.rs      # LaunchConfig::with_agent_marker
crates/tervin-app/tests/{unknot_reach,unknot_campaign,task_launch}.rs
crates/agent-runtime/tests/acp_session.rs
ui/src/design/tervin/ApprovalCard.tsx, ui/src/surfaces/{agents,review,specs,board,settings,history}/, the Usage surface (spec 011)
ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/AGENTS.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| Eight IPC commands rather than one passthrough | Each names its verb, so the source scan can hold FR-005 | A generic `unknot_run(args)` would let any caller run a human-only or writing verb |
| Two spawns per read (`--version` and the read) | The version is not in any read's JSON | Caching the version across reads would draw a stale one after a plugin upgrade; a cache keyed on the binary's mtime is a later optimisation if the cost is measured |
| Fourteen of 44 tasks blocked | Five on specs 002, 004, 011 (two), 027; two on Unknot's own repository; seven on the owner | Building their pieces here would copy another spec's work |
