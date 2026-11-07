# Feature Specification: Unknot inside Tervin

**Feature Branch**: `021-unknot` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: QuintinBotes/unknot, 0.3.3 on `origin/main` (e4a97a1, 2026-10-14); the checkout
`~/Projects/unknot` is on `roadmap-1`, 28 commits ahead at 0.4.0 unreleased (04dab26, 2026-10-18;
`package.json:3`). Its README still says "Version 0.1.0 is pre-release" (`README.md:175`). Nothing
here was run except `--help`, `--version` and `git log`.

## Context

Unknot is governed simplification: `map -> diagnose -> explain -> (decompose) -> plan -> approve ->
apply -> verify -> approve change` (`~/Projects/unknot/docs/concepts.md:7-11`). What a wrapper would lose is
the graph: every fact carries `source_type`, `source_ref` as `path:line`, `extractor`, `commit`,
`observed_at`, `confidence` (`docs/concepts.md:17-27`; `schemas/provenance.schema.json:8-50`);
evidence carries one of five labels, Observed, Corroborated, Inferred, Unknown, Contradicted, both
sides of a contradiction kept (`concepts.md:30-38`; `schemas/finding.schema.json:321-325`); `unknot
status --json` reports `graph.{mapped_commit, head, stale}` (`concepts.md:40`;
`runtime/cli/commands/status.mjs:21-22,55`); findings answer ten questions or say they cannot
(`concepts.md:46-57`; `unknot explain <F-id> --json`, `docs/commands.md:147-149`).

The contract Tervin reads: `--json` after positionals, errors `{"error":{code,class,message,run_id,
slice_id,retryable,details}}` (`runtime/cli/main.mjs:88-92`; `runtime/core/errors.mjs:5-21`), exits
0 to 4, 3 for `UK_POLICY_DENIED` or `UK_APPROVAL_REQUIRED` (`commands.md:30-38`), output redacted
(`commands.md:20`). `graph neighbourhood <path> --depth N --type T --json` returns `{roots, depth,
nodes:[{id,type}], edges, edge_count, capped}` (`runtime/cli/commands/graph.mjs:14,233-238`); `graph
node <id>` prints JSON with `provenance: [{source_type, source_ref, extractor, confidence}]` for a
node it holds and the text `no node <id>` otherwise (`graph.mjs:102-108`); `graph hubs --json`
ranks `IMPORTS` fan-in, `--limit` default 50 (`commands.md:175,179`); `diagnose --json` returns `findings[]` with `id`, `priority.score`, `risk`,
`kind`, `title` (`runtime/cli/commands/diagnose.mjs:15-16`). The stdio MCP server `bin/unknot-mcp` is
read-only except `submit_handoff` (`runtime/mcp/tools.mjs:1-3,324`) and resolves its project from
`CLAUDE_PROJECT_DIR` or the cwd (`runtime/mcp/server.mjs:83`). `unknot` is not on this machine's
PATH: the binary is `~/Projects/unknot/bin/unknot`, `unknot cli install` writes a shim
(`commands.md:103`), and `node:sqlite` needs Node 22.13 (`package.json:34-36`).

Human-only verbs (`approve`, `attest`, `keys generate`, `config accept`, `run end`) refuse unless
stdin and stdout are a terminal and `CLAUDECODE` and `CLAUDE_CODE_ENTRYPOINT` are unset
(`commands.md:40-44`; `runtime/cli/util.mjs:111-118`); `currentActor` makes an actor an agent from
the environment but a human only from the TTY (`util.mjs:47-53`); `accept` and `reject` from a
non-human are refused outside a run the person started (`runtime/cli/commands/decide.mjs:14-19`).
Only Claude Code is a host: confinement lives in its hooks (`COMPATIBILITY.md`;
`docs/security-model.md:52-58`), `skills/apply/SKILL.md:49-52` forbids handing a slice to another
agent, and MCP servers outside `mcp.allowed_servers` are denied in a run (`security-model.md:58`).
`hooks/hooks.json` uses exec-form `args` on all eight handlers, which Muse rejects, beside a second
fatal `invalid-plugin-package` error: both are spec 004's (FR-001, FR-004). Claude lists
`unknot@quintinbotes 0.3.3`, `enabled: false` (`claude plugin list --json`, 2026-11-03); Codex has none.

Tervin today: blast radius is lexical and says so, named paths plus `Widening`s
(`crates/rules-engine/src/blast.rs:11-24,27-30`), computed only for `ActionKind::Command`
(`crates/rules-engine/src/policy.rs:578-582`), carried on `PermissionRequest.blast` (`policy.rs:368`;
`ui/src/lib/api.ts:466`), drawn as "It reaches" and `approval-blast-paths`
(`ui/src/components/ApprovalSheet.tsx:364-366,467-520`) and in the inbox
(`ui/src/surfaces/agents/useAgents.ts:86,105,606-613`). A reach is a place, never a verdict
(`blast.rs`, `every_reach_has_a_phrase_and_none_of_them_is_a_verdict`). `LaunchConfig.env` is every
launched agent's environment, empty values are removals (`crates/agent-runtime/src/runtime.rs:185-192`),
and `PORT`, `TERVIN_PORT` are already written there (`runtime.rs:242-247`); `TERVIN_AGENT` exists
nowhere in `crates/` or `ui/src`. Runtime ids: `claude-code` (`crates/agent-runtime/src/claude/mod.rs:60`),
`codex` (`codex/runtime.rs:326`). `mcp.json` goes to ACP agents only, stdio (`crates/agent-runtime/src/
mcp.rs:3-7,31`). Insights is `UnbuiltSurface` (`ui/src/components/UnbuiltSurface.tsx:56`). Specs are
`.tervin/specs/<slug>.md` via `spec_save` (`crates/tervin-app/src/work.rs:4,992`); the plan gate files
proposed Tasks (`ui/src/surfaces/specs/SpecFiles.tsx:464`; `GateKind::Plan`,
`crates/tervin-core/src/work.rs:186-190`); a Task carries `key`, `branch`, `worktree`
(`crates/tervin-work/src/model.rs:148,158,165`); a Thread is `Isolated { worktree }` or `Shared { path,
reason }` (`crates/tervin-app/src/commands.rs:3724-3729`); Approve squash-merges
(`ui/src/surfaces/review/useVerdict.ts:102-104`). Binaries resolve through `tervin_core::binaries`
(`locate`, `run_briefly`: `crates/tervin-core/src/binaries.rs:232,509`).

Two graphs could answer one question. Unknot's map has per-fact provenance, confidence and a
commit, so the blast-radius section is Unknot's; spec 026 already says so (`specs/026-stack/spec.md`
US3: "Unknot's reach is 021's, and the stack's Graphify blast-radius step is not reproduced") and
keeps Graphify as the `stack` row's freshness sub in Settings (026 US4, FR-005).

## Design authority

- **Approval sheet and the graph inspector's gate rows** D:938-940: `Command`, `Classified`,
  `Verdict`, `Answered in`, `Deadline kind`, `Ledger`. The design draws no path rows; the product's
  `approval-blast-paths` section is where the Unknot rows go, after the named paths. Design gap:
  the owner draws the paths and the reach rows in the sheet.
- **Review, Changes** D:1374-1378: mono path, role tag, `+a -b` meta. **Overlap** D:1379: mono path,
  sub naming the other Thread. The Unknot rows sit under each as sub-rows with the same mono main.
  Empty: "no Unknot map for this project; `unknot map` builds one".
- **Insights** D:1356-1368 is four panels, cost, approval wait, verdicts, tokens, and the blurb
  "Observed metrics only. No forecasts." (D:1268). An "Architecture, per Unknot" panel is a design
  gap composed from the row shape at D:1316 (mono main, tag, sub, meta) and the panel-level
  `empty: true, emptyText` at D:1456. No bar: Unknot's priority has no denominator Tervin can name.
- **Specs, plan gate** D:1323: "Proposed tasks, plan gate" with action "Approve task list". A
  campaign's slices land here. The spec row shape is D:1316.
- **Review, Verdict** D:1371 three buttons; the note slot (`hasNote`) carries Unknot's own approval
  sentence. **Merge queue** D:1380-1385 and the card overlap chip D:146 are spec 013's.
- **Status words**: the `Partial` pill D:1430 for a host row and the `observed` tag D:1352 for a
  Ledger row; `Clarifying` D:489 and the launch refusal D:824 are not this spec's.

## User Scenarios & Testing

### User Story 1 - Blast radius gains Unknot's fan-in (Priority: P1)

The sheet says where a command is pointed; Unknot's map says who depends on it. Under the named
paths, a section **"Reaches, per Unknot's map"**: for each path placed `inside_worktree` or
`inside_project`, `unknot graph neighbourhood <path> --depth 1 --type IMPORTS,CALLS --json`; the
edges whose `to` is the root are the importers, drawn "imported by 14 modules", one mono row per
importer, each expandable to `graph node <id>`'s `provenance` rows: `source_ref`, `extractor`,
`confidence`, `source_type` (an `inference` source draws its confidence in the sub). If the path is
in `graph hubs --json`'s list, the sub adds "hub rank 3 of the top 50 by IMPORTS fan-in"; otherwise
nothing. The section header reads "per unknot <version> at <mapped_commit>" from `unknot status
--json`, and "stale: map at <mapped_commit>, HEAD at <head>; `unknot map` refreshes it" when
`graph.stale` is true. The section fills after the sheet opens and says "reading Unknot's map"
while it does; it never delays the buttons, because the hook's clock is 5 s
(`crates/agent-runtime/src/claude/hooks.rs:55`). Nothing here gates: the risk level, the reach
labels and the widenings are byte-identical with and without the section. The same section sits on
Review, Changes for each file in the diff and under the Overlap row for the shared path.

**Independent Test** (`crates/tervin-app/tests/unknot_reach.rs`): resolve `unknot` through
`binaries::locate`, return early naming the arm when it is `NotInstalled` or `Unproven`, or when
`node --version` is below 22.13. Temp git repo with `a.ts` holding `import "./b.ts"`; `unknot init`,
`unknot map`, one commit. `unknot_reach("./b.ts")` returns one importer `module:a.ts` with a
provenance row whose `source_ref` is `a.ts:1`; after a second commit `stale` is true and `head` is
the new hash. `ui/src/components/approval.unknot.dom.test.tsx`: a request for `rm -rf ./b.ts` with
that fixture draws "imported by a.ts" under `approval-blast-paths`, and the DOM of the risk row and
every `approval-widening-*` node equals the DOM without the fixture.

- Given a named path inside the worktree and a mapped project, When the sheet opens, Then the
  Unknot rows appear under that path with the map's commit in the header.
- Given `unknot status` says `stale`, When drawn, Then the header carries both commits and the rows
  still draw, labelled stale.
- Given no `.unknot/` (`UK_NOT_INITIALIZED`, `runtime/context.mjs`), When drawn, Then one sentence:
  "no Unknot map for this project; `unknot map` builds one".
- Given `unknot` unresolved, When drawn, Then `NotInstalled` reads "unknot is not installed; it is
  `~/Projects/unknot/bin/unknot` or `unknot cli install`" and `Unproven` reads "could not tell
  whether unknot is installed: <reason>" (`binaries.rs:87-99`), never collapsed into each other.
- Given `capped: true`, When drawn, Then the count reads "N shown, cut by Unknot's cap".

### User Story 2 - An agent Tervin launched is not a human to Unknot (Priority: P1)

Unknot's human check is the TTY plus two Claude variables. A Codex or Muse Thread's shell could
reach a pane's TTY, and the spec makes no claim about those hosts' shell tools. Tervin writes
`TERVIN_AGENT=<runtime_id>` into `LaunchConfig.env` on every Thread it launches; every process the
agent spawns inherits it. There are two launch sites and both get it, after the profile's
environment so a profile cannot clear it: the composer's (`crates/tervin-app/src/commands.rs:4570`,
which never calls `with_port`) and `task_launch`'s (`crates/tervin-app/src/work.rs:3936`, beside
`with_port` at `:3946`); `with_port` alone would miss every composer Thread. The id is the launching
runtime's own (`runtime.identity()`). Unknot's `currentActor` and `requireHumanTTY` treat
`TERVIN_AGENT` as they treat `CLAUDECODE`, and the refusal names it. This is not shell-integration
(`crates/shell-integration` is the OSC 133 hook set for panes a person types in) and not the rules
engine. **It is a marker, not a boundary**: an agent can unset it, which Unknot's own comment says of
`CLAUDECODE` ("environment variables are not evidence (a model can unset CLAUDECODE)",
`runtime/cli/util.mjs:47-49`); what still stops an agent at `approve` is the passphrase read from
`/dev/tty`. Nothing on this path says an agent "cannot" pass Unknot's check.

**Independent Test**: `crates/tervin-app` gains `every_launch_carries_the_runtime_id_as_tervin_agent`:
the `LaunchConfig` each of the two sites hands to `runtime.launch` carries
`("TERVIN_AGENT", <runtime id>)` after the profile's pairs, and a child spawned through `apply_env`
with `/bin/sh -c 'printf %s "$TERVIN_AGENT"'` prints `claude-code`. In unknot, on a mapped and
diagnosed fixture: `TERVIN_AGENT=codex` on a real pty, `currentActor()` is `model:main` and `unknot
accept <F-id> --rationale x`, for a finding `diagnose` listed, exits 3 with `UK_POLICY_DENIED` and
`policy: decision.human_only` (an unknown id fails earlier, `decide.mjs:12`, exit 1).

- Given a Thread launched from the Board or the composer, When its shell runs `unknot approve`,
  Then Unknot refuses with "this looks like an agent session (TERVIN_AGENT is set)".
- Given a person typing `unknot approve` in a Tervin pane, When it runs, Then `TERVIN_AGENT` is
  absent (panes are not Threads) and the passphrase prompt reads `/dev/tty` as today.
- Given a host the person started by typing `codex` into a pane, Then no marker exists; unknot's
  plugin row in Settings' Context panel (004 US3) says "a host started in a pane carries no
  `TERVIN_AGENT`".

### User Story 3 - Findings with their provenance, in Insights (Priority: P2)

Insights gains "Architecture, per Unknot": hubs (`graph hubs --json`), cycles (`graph cycles --json`,
`{size, members, cycles, cycles_truncated, cut}`, `commands.md:178`) and ranked findings (`diagnose
--json`). `diagnose` is not a read: it starts and ends an Unknot run and records its findings in
`.unknot/` (`runtime/cli/commands/diagnose.mjs:10`, `withRun` at `runtime/cli/util.mjs:171-178`),
and the CLI has no read-only findings listing. So the findings section runs it only on a person's
click, a button "Run unknot diagnose (records a run in .unknot/)", and otherwise draws the last
answer it was given with its time; hubs, cycles and explain are reads and fill on open. A finding
row: tag = its evidence label, main = `title`, sub = "F-12 · <kind> · <risk> · priority 0.812, per
unknot <version> at <mapped_commit>", meta = the first evidence `source_ref`. **Explain** draws
`unknot explain F-id --json`'s ten answers as rows, "cannot answer" kept as Unknot wrote it, and
alternatives with "retain" among them. Accept and Reject are not controls here: they are human and
TTY-bound, so the row offers "Fill a pane with `unknot accept F-12 --rationale \"\"`", which fills
and does not run (CLAUDE.md picker rule). The stale header is US1's. Spec 011 builds the surface;
this spec owns the panel and its tests.

**Independent Test** (`ui/src/surfaces/insights/architecture.dom.test.tsx`): a recorded
`diagnose --json` with one `contradicted` finding draws the tag "Contradicted" and both evidence
items; a finding whose `2_evidence` is empty draws "cannot answer" and no bar exists anywhere in
the panel.

- Given the panel opens on a mapped project, When nobody has pressed the diagnose button, Then no
  `diagnose` process is spawned and the findings section says what the button will record.
- Given a finding row, When the person chooses Explain, Then ten rows appear in Unknot's order and
  the alternatives include "retain".
- Given the fill action on a finding, When chosen, Then the pane's prompt holds `unknot accept F-12
  --rationale ""` and nothing has run.

### User Story 4 - A campaign as a Spec, slices as proposed Tasks, the bundle in Review (Priority: P3)

A campaign is an objective, alternatives, a selected approach, a rationale and ordered slices
(`concepts.md:94`); a slice has a state machine `AWAITING_APPROVAL -> PATCHING -> VERIFYING ->
REVIEW_READY -> ACCEPTED` (`concepts.md:110`; `commands.md:293-298`). On Specs, "Plan from an Unknot
campaign" writes a new `.tervin/specs/<CMP-id>.md` with the objective, alternatives and rationale as
the body. No route creates a Spec file today: `spec_save` writes back a Spec whose row already
exists (`save_spec_text` -> `row`, `crates/tervin-app/src/work.rs:2241-2243`, `:2126-2136`), and a
row is adopted only from a file already on disk (`:1953`). So FR-001 adds `unknot_campaign_spec`,
which writes through the same `spec_file` slug check (`:1860-1885`) and regular-file check
`save_spec_text` uses, refuses a path that exists, and lets `spec_list` adopt it. The plan gate
(D:1323) then lists one proposed Task per slice, handed to `plan_gate_approve` with plan id
`unknot:<CMP-id>` (`work.rs:1133-1144`), each title beginning with the slice id (`UK-0001:
<objective>`; Unknot mints `UK-`, `UK-DB-`, `UK-INFRA-` ids, `runtime/plan/campaign.mjs:41-42`), in
the campaign's slice order from `unknot plan show <CMP-id> --json` (`commands.md:216`). The Task's
`key` is minted as every filed Task's is (`crates/tervin-work/src/store.rs:1477`), never the slice
id. The card draws the slice's state from `unknot slice
<id>` (`slice.mjs:31`) as a chip "REVIEW_READY per unknot"; Tervin never moves a Task on Unknot's
word. Launching a slice Task places the Thread `Shared` with the reason "Unknot creates the slice
worktree itself (`unknot apply start`)" and the prompt `/unknot:apply <slice>`; routing (002) names
Claude Code only, with the sentence "Unknot's slice confinement runs in Claude Code hooks only". In
Review the proof bundle `.unknot/runs/<run-id>/` (`concepts.md:160-176`; `bundle.mjs:111-112`) is
drawn: `diff.patch` as the Changes rows, `verification.json` obligations as rows with their status
word and a "human" tag, `uncertainties.md` and `recovery.md` as rows, every line "verified by
Unknot's broker" and never joined to Tervin's `TestSummary`. The Verdict note reads "Unknot's change
approval is separate: `unknot approve <slice> --role <role> --as <you>` in a pane you type in; this
slice is <state> per unknot".

**Independent Test**: a temp repo with a planned campaign of two slices from
`unknot plan --proposal <fixture>.json`, which reads the file and calls `createCampaign` with no
model (`runtime/cli/commands/plan.mjs:28-30`; it needs mode `plan` in `.unknot/config.yaml`,
`:26`); "Plan from an Unknot campaign" writes the spec file, `spec_read` returns it, the plan gate
shows "File the 2 proposed Tasks" (`SpecFiles.tsx:464`) with titles beginning `UK-0001` and
`UK-0002`; the card chip reads "AWAITING_APPROVAL per unknot", the state `plan` leaves a slice in
(`campaign.mjs:117`), and `Task.status` is unchanged. No step needs `unknot approve`, which is
human-only and signs with a key.

- Given `.tervin/specs/CMP-1.md` already exists, When "Plan from an Unknot campaign" runs for
  `CMP-1`, Then it is refused naming the file and nothing is written.
- Given a slice Task, When Unknot's state moves to `REVIEW_READY`, Then the chip changes and the
  card stays in its column until a person or a Tervin verdict moves it.

### User Story 5 - Other hosts read; only Claude Code applies (Priority: P3)

Tervin lists `unknot-mcp` in its `mcp.json` for ACP agents (`mcp.rs:31`, stdio); Claude Code, Codex
and Muse read their own plugin state, drawn per host in Settings' Context panel plugin rows (004 US3;
the Claude cell reads "0.3.3, disabled"). On Codex (027) and Muse (003) Tervin Rules gate the agent's actions: Tervin's
gate, drawn as such, not Unknot's confinement, which is Claude hooks only; `apply` Tasks route to
Claude Code (US4). Inside an Unknot run Tervin's own MCP server (`crates/tervin-app/src/mcp_server.rs`)
is denied unless listed in `mcp.allowed_servers`; the Thread row says so and Tervin never edits
`.unknot/config.yaml` (Constitution III).

**Independent Test** (`crates/agent-runtime/tests/acp_session.rs`, existing peer): an `mcp.json` naming
`node ~/Projects/unknot/bin/unknot-mcp` reaches the ACP peer's `session/new` as that server, args
and env intact; return early without the binary.

- Given a slice Task, When the launch modal routes it, Then only Claude Code is offered, with the
  sentence "Unknot's slice confinement runs in Claude Code hooks only".
- Given a Codex Thread whose shell runs `unknot graph hubs`, When drawn, Then its gate row names
  Tervin Rules on 027's route, never Unknot's confinement.

### Edge Cases

- `unknot map` running: a `run_briefly_for_status` bound of 10 s, the row reads "did not answer in
  10 s". The bound is a guess until measured: nobody has timed a read on a mapped project, and the
  first implementation records the time on the US1 fixture and writes it beside the constant.
- `UK_WORKSPACE_UNACCEPTED` (`errors.mjs:21`): "Unknot's config for this project is not accepted;
  `unknot config accept` is yours to run" (human-only, `commands.md:42`).
- A path placed `elsewhere` or `system_root`: no Unknot row; the map is per project.
- Output is redacted by Unknot (`commands.md:20`); Tervin draws `[REDACTED:<kind>]` as given.

## Requirements

- **FR-001**: `crates/tervin-app/src/unknot.rs` with IPC `unknot_status`, `unknot_reach`,
  `unknot_diagnose`, `unknot_explain`, each one CLI spawn through `binaries::spawn_name` and
  `run_briefly_for_status` (`binaries.rs:529`; `run_briefly` drops the exit code, which is the one
  thing Tervin observes here), never the daemon, never the MCP server from Tervin's side; and
  `unknot_campaign_spec`, which writes one new Spec file (US4) and nothing else; named in
  `docs/ARCHITECTURE.md` and each with an `invoke()` caller in the same commit
  (`docs.cratemap.test.ts`, `ipc.registered.test.ts`). The IPC surface is on CLAUDE.md's
  plan-plus-adversarial-review list.
- **FR-002**: The reach section draws only from `neighbourhood`, `node`, `hubs` and `status`; it
  changes no `RiskAssessment`, no `Reach` and no `Widening` (US1 DOM test).
- **FR-003**: `LaunchConfig.env` carries `TERVIN_AGENT=<runtime_id>` on every launch.
- **FR-004**: Every row drawn from Unknot carries "per unknot <version> at <mapped_commit>" and the
  stale sentence when `graph.stale`; Tervin's observation is the exit code, the version and the
  commits, nothing else is Tervin's.
- **FR-005**: `accept`, `reject`, `approve`, `attest` are never run by Tervin; the only control is a
  picker fill of the command text.
- **FR-006**: A slice Task's status moves only by a person or a Tervin verdict (`MoveActor`,
  `model.rs:210-230`); the slice state is a chip.
- **FR-007**: Bundle lines never enter `TestSummary`. When Review first reads a slice's bundle,
  one sealed row is written through `append_run` (`crates/block-engine/src/store.rs:1881`) with
  `Actor::External { tool: "unknot" }` (`crates/block-engine/src/run.rs:68`) and the bundle path as
  its intent, drawn "unknot (self-reported)" in the form 001 US4 names
  (`ui/src/surfaces/runs/useRuns.ts:17`); a new writer of sealed rows gets the plan and adversarial
  review Constitution IV requires.

**Key Entities**: `UnknotReach { path, version, mapped_commit, head, stale, importers: [{ id,
provenance: [{ source_type, source_ref, extractor, confidence }] }], hub_rank: Option<(u32, u32)>,
capped }`; `UnknotFinding { id, kind, risk, priority_score, label, title, source_ref }`;
`SliceChip { slice_id, state, risk, worktree, diff_hash }`.

## Success Criteria

- **SC-001**: Every Thread Tervin launches, from the composer and from `task_launch`, carries
  `TERVIN_AGENT`, and with it set Unknot's human check refuses (US2 tests on both sides). An agent
  that unsets it is not claimed to be stopped by this marker.
- **SC-002**: A command naming a mapped file shows its importers with `path:line` provenance in
  the sheet, the inbox, Review Changes and Overlap, from one `unknot_reach`.
- **SC-003**: With and without Unknot, the risk, reach and widening DOM is identical.
- **SC-004**: Every Unknot-sourced row names version and commit; a stale map is never drawn as
  current.
- **SC-005**: A campaign becomes a Spec and proposed Tasks without Tervin writing to `.unknot/`.

## Assumptions

- An ACP agent spawns `mcp.json` servers from the Thread's cwd, so `unknot-mcp`'s cwd fallback finds
  the project; unverified, and the row says "project per the agent's cwd".
- Codex's and Muse's shell tools without a TTY: unverified; US2 claims nothing for a host started
  by typing in a pane.

## Changes outside this repository

- `~/Projects/unknot`: `runtime/cli/util.mjs` `currentActor` and `requireHumanTTY` read
  `TERVIN_AGENT` beside `CLAUDECODE`, message and `docs/commands.md:42` updated, one test. Hooks to
  shell form and `mcp.json` are spec 004 FR-001, FR-002, FR-004.

## Decisions for the owner

- A slice Thread is placed `Shared` because `unknot apply start` makes its own worktree and needs
  a clean main checkout (`commands.md:242`); the alternative, Tervin's worktree with Unknot nesting
  inside it, is untested. [NEEDS CLARIFICATION: Shared placement for slice Tasks, or Tervin's
  worktree?]
- Whether Approve and merge on a slice Task is refused until `slice.state` is `ACCEPTED`. This
  spec recommends refusing with the Verdict note's sentence, since the campaign exists to put a
  signature before a merge.
