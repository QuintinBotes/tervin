# Feature Specification: Circuit Breaker composed with Tervin Rules

**Feature Branch**: `022-circuit-breaker` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `4a5c3a9`)
**Input**: QuintinBotes/circuit-breaker 0.2.0 (`~/Projects/circuit-breaker`, `97f63ab`, clean); research `docs/research/2026-11-03-factory/warden-circuitbreaker.md` §B, `docs/research/2026-11-03-factory/best-of.md` §8, `docs/research/2026-11-03-factory/premises-018-026.md` §022; controller rulings 7, 8, 9, 15. Design lines are `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`, written `D:NNN`.

## Corrections, 2026-12-22 (T004)

Read against circuit-breaker's source and run in temporary repositories: `97f63ab` (`main`, 0.2.0) and
the checkout at `2b5ccc3` (branch `what-only-reads`, not merged, also 0.2.0, with an uncommitted change
to `lib/controller.mjs`). Line numbers below are `97f63ab`'s. Where a sentence below disagrees with this
list, this list is right.

1. Two contracts carry the version 0.2.0. Tervin uses only what both have: `check --tool --command
   --path`, `check-stop --message`, `status --json`, their exits, and the text they print. The checkout
   adds `--json`, `--stdin`, `--kind`, `outcome`, `pendingInterrupt` and `cb confirm`, and promises its
   exits within a schema version; Tervin does not use them until `main` has them.
2. A state file of another version exits 1 with an uncaught error at `97f63ab`, and 2 with a sentence at
   `2b5ccc3`. Both deny. The first is Tervin's refusal and the second circuit-breaker's.
3. **`cb check --tool Bash --command "--x; rm -rf src"` exits 0 at `97f63ab`** ("empty command"): its
   flag parser takes a value that starts with `--` for another flag. Tervin puts a space before the line.
4. `apply_patch`, `PowerShell` and `Monitor` pass at `97f63ab` as "not a mutation". Tervin sends them as
   `Edit`, `Edit` and `Bash`. ACP's own words `edit`, `delete`, `move` and `fs/write_text_file` go as
   `Edit` too: US2's table did not have them.
5. `check-stop` has a third exit 0: `no change was made in this session`, which is not a verification
   and is drawn in those words. SC-005's "exits 2 with no verification" holds once the tree changed.
   With a message not in the seven-line format the honest unknown exits 3 at `97f63ab` and 2 at `2b5ccc3`.
6. `since` is when the current phase began (`cb transition` rewrites it), not when the session opened, so
   US3's join window `[since, now]` would miss every experiment once the phase moved. The window is from
   the log's last phase change before the record to the record's own `at`.
7. A refusal circuit-breaker did not make is not credited to it: a timeout, a missing `cb` and an exit
   other than 0 or 2 are audited with actor and authority `tervin`. FR-001 said `circuit-breaker` for all.
8. The session is looked for from the call's directory **and** from the one the Thread was started in:
   an agent that runs `cd /tmp` would otherwise leave the session. The two may differ, and both are asked.
9. `cb` is a common name (a clipboard tool has it), and another program could exit 0. Tervin uses a `cb`
   only where the `package.json` beside its `bin` names circuit-breaker.
10. `cb end` renames the file to `state.json.<ms>.closed`.
11. The evals figure stands: mean delta -0.147, worse on three cases and better on none, not re-scored.
    `cb check` answers in 60 ms and does no git work where a session is open.
12. `check-stop` is given a last message only where one Thread is in the checkout. With none, exit 3 reads
    `honestly unverified: <gates>; no report of the agent's was read`. The clause for a session that could
    not be read is `circuit-breaker session open; cb could not be asked`: a missing `cb` is one cause of
    several, and Review gives the reason.

## Context

**What circuit-breaker is.** A debugging session as an enforced state machine: eight states
(`lib/controller.mjs:26-45`: INACTIVE, OBSERVE, HYPOTHESIZE, EXPERIMENT, PATCH, VERIFY, SUSPENDED,
DONE), where mutation is `allowed` only in INACTIVE and PATCH and VERIFY cannot lead to PATCH
(`:41-43`); eight gates, two critical (`reproduction`, `unit`), never a score (`:48-57`;
`README.md:204-205`). A session is a file, `<root>/.claude/circuit-breaker/state.json` (`:236-238`),
version 2 (`:160`), found by walking up from the cwd (`:199-211`, `CLAUDE_PROJECT_DIR` wins when
set); no file means INACTIVE, which permits everything (`:463-468`), and a file of another version
is refused rather than migrated (`:471-475`). `cb end` renames the file `.closed` (`:1287`).

**The host-neutral surface.** `cb check --tool <name> [--command <cmd>] [--path <p>]` prints a
reason and exits 0 (permitted), 2 (forbidden) or 1 (the state is of another version) (`:1868-1880`); `cb check-stop [--message <report>]`
prints a reason first and exits 0, 3 or 2 (`:1882-1892`), and the exit alone does not say verified:
exit 0 prints `verified against the current tree` when nothing is outstanding, and also prints
`unverified, and the report says so` when the only outstanding items are critical gates recorded
`unknown` with evidence and `--message` says the work is not verified (`:1186-1209`); exit 3 is
that same honest-unknown case while the report does not yet say so, or no `--message` was given
(`:1196-1220`); exit 2 is unsupported (`:1223-1228`). `README.md:84, 268-274` describes the honest
case as exit 3 only, which the code does not match; `cb status --json` prints the state
file plus `treeNow`, the fingerprint of the tree now (`:1396`). A verification is recorded against
`verification.diffHash` and is stale when that differs from the tree (`:1167-1170`); the session's
own `diffHash` at the root (`:445`) is the tree at `cb init`, a different field. `judge()` lets any
tool name it cannot classify through as "not a mutation" (`:982-984`) and ignores `--path`
(`README.md:296`, "a discipline rather than a security boundary"). `acknowledge`, `interrupt` and
`end` are refused to the agent in every spelling (`:1041-1066`); a person types them.

**What it records, and who wrote it.** Hypotheses carry `claim`, `because`, `falsifier`, `blames`,
`cites` or `undocumented`, `status` (`:1448-1456`); experiments carry `command`, `exit`,
`classification`, `at`, `diffHash` (`:1683-1691`); gates carry `result`, `evidence`, `at`
(`:1858-1862`). Every one is a command the agent runs, so "a verdict it never obtained is a verdict
it can still type" (`README.md:285-288`). `cb` is not on this machine's PATH (`cb --help`: command
not found); Codex has the plugin installed and enabled at 0.2.0 (`codex plugin list --json`), Claude
and Muse do not; Muse validates it claude-compatible, partial (spec 004). Its own evals: mean delta
**-0.147**, the plugin arm worse on three of five cases and better on none, the suite corrected
afterwards and not re-scored (`evals/README.md:87-88, 95-96`).

**What Tervin has.** One arbiter for every adapter: `PermissionArbiter::decide(ArbiterRequest {
thread_id, runtime_id, tool_name, input, cwd, wait })`
(`crates/agent-runtime/src/runtime.rs:417-448`), implemented by `TervinArbiter`
(`crates/tervin-app/src/state.rs:2529`), which renders the action, picks `ActionKind` from the tool
name (`:2549-2554`; shell tools are `["Bash", "execute"]`, `:2294`), writes a `requested` audit row
(`:2570`), evaluates Rules (`:2568`) and on `Deny` writes a `decided` row and a Ledger refusal with
`Gate::EnforcedDeny` (`:2594-2609`; `crates/block-engine/src/run.rs:138`); `AuditRecord` has
free-text `actor` and `authority` (`crates/block-engine/src/store.rs:2514-2526`). `ledger.rs:11-16`
documents two moments, a Block finishing and a gate refusing; the tree also appends on a Task launch
(`crates/tervin-app/src/work.rs:3955, 3981`) and on a `tervin mcp` call (`mcp_server.rs:310, 479`).
A Claude Thread's hook answers `deny` or `defer` only (`crates/agent-runtime/src/claude/hooks.rs:104-109`),
matches every tool (`:162`), has 5 seconds (`:55`), and `native_permission_bridge` is `Partial`
until a hook has called in (`claude/mod.rs:237-242, 902-910`). `codex exec` has no approval channel,
`Unsupported` (`codex/runtime.rs:10-12, 221-223`; `docs/AGENTS.md:33-35`); spec 027 adds the
app-server gate. No Muse adapter exists; spec 003 adds MSP `approval/request` through this same
arbiter. A Block has `thread_id`, `command`, `started_at`, `exit_code`
(`crates/block-engine/src/model.rs:183-194`); `BlockFilter` selects by `thread_id`,
`command_contains`, `since`, `until` (`crates/block-engine/src/query.rs:42-55`). `DecisionAuthority`
is `Tervin | ProviderNative | TervinPolicy` (`crates/tervin-core/src/events.rs:192-199`).
`tervin_core::binaries::locate` answers with `Located`'s four arms (`binaries.rs:87, 232`).

**The composition rule.** Rules decide risk and approval; circuit-breaker decides whether the
session's phase permits the kind of action. **Deny wins on both sides; neither may allow.** Tervin
asks `cb` before it asks the person, so nobody is asked to approve what `cb` will refuse. A host's
own refusal (a Codex `declined`, a Muse `resolvedBy: policy`) stays credited to the host, never to
Tervin or to `cb` (`docs/AGENTS.md:59-60`).

## Design authority

The design draws no circuit-breaker element; every slot below exists and its data is labelled.

- **Thread card** (D:178 status pill, D:180 the action line) and the **Agents rows** (D:1309 "Needs
  your answer", D:1312 "All agents", each `threadRow` with `sub: t.action`, D:1280) and the
  **Threads inspector** `Doing` row (D:1117): the phase is the first clause of the action text,
  `OBSERVE since 10:41, circuit-breaker · <what the Thread is doing>`. The `State` row (D:1116)
  keeps the `ST` label (D:483-491); it is the Thread's status, not the phase. No session file: no
  clause, nothing else changes. `cb` missing while a session file exists: the clause reads
  `circuit-breaker session open; cb not found` and the arbiter fails closed (US1).
- **Trace gate node** `Verdict` row (D:938): `refused by circuit-breaker in OBSERVE` for a cb deny,
  beside the design's `refused by you`; the agent node's rows (D:910-915) gain nothing.
- **Review › Verdict** row (D:1370-1371): the `note` slot carries the `check-stop` reading, decided by
  the exit and cb's first line together: `verified against the current tree` (exit 0 with that
  line), `honestly unverified: <gates>, and the report says so` (exit 0 with `unverified, and the
  report says so`), `honestly unverified: <gates>; the report does not say so yet` (exit 3), or
  `unsupported: <cb's first missing line>` (exit 2). `--message` is the Thread's last assistant
  message when the runtime reported one, else absent; with `stale: verification at <h1>, tree at <h2>`
  when `verification.diffHash` is not `treeNow`. No session: the note is whatever it is today.
- **Review, a composed panel "Circuit breaker"** under Verdict, in `Rows` from the component sheet:
  a design gap (the design draws Verdict, Changes, Overlap, Merge queue, D:1370-1385, and no
  hypotheses). Header: `<state> since <t>, verification at <h1>, tree at <h2>, per cb 0.2.0`. Rows:
  hypotheses (claim, blames, cites or `undocumented: <what was searched>`, status or verdict),
  experiments (command, exit, classification), the eight gates (`pass | fail | unknown | not
  recorded`, evidence), each with its provenance tag. Absence: `no circuit-breaker session in this
  worktree`. Three buttons, **Acknowledge**, **Interrupt**, **End**.
- **Merge queue** (D:1380-1385): the `cb check-stop` row spec 013 US2 already names; this spec
  supplies its words and that only `unsupported` sets `stopped`.
- **Runs › Trace** (D:1346-1352): cb's `log` entries (transitions, hypotheses, gates, hook
  observations) are rows under a sub-heading `circuit-breaker session`, read from `cb status --json`
  at draw time, tagged with cb's own event name and the sub `recorded by circuit-breaker`; never
  `observed`, which is Tervin's word (D:1352), and never appended to the Ledger chain.
- **Ledger › Entries** (D:1391-1393): a cb deny is a `Refused` row whose sub reads `circuit-breaker
  in <STATE>: <reason>. <Runtime> on <host>`.
- **Settings › Advanced › Agents › Discovered runtimes** (`ui/src/surfaces/settings/agents.tsx:222`,
  the Advanced panel spec 016 E1 keeps beside the design's ten; the
  design's absence sentence form is D:1428 "codex not found on PATH either"): one row
  `circuit-breaker (cb)` from `locate("cb")` with `Located`'s note and the sub `Its own evals
  scored the plugin arm worse on three of five cases and better on none (mean delta -0.147), not
  re-scored since`: the one place Tervin offers the tool, so the one place the figure must appear.

## User Scenarios & Testing

### User Story 1 - One arbiter, two vetoes (Priority: P1)

For a Thread whose cwd sits under an open session, `TervinArbiter::decide` runs `cb check` before
Rules. Exit 2: `Deny { reason: "circuit-breaker: <stdout>" }`, audit `decided denied` with `actor`
and `authority` `circuit-breaker`, a Ledger refusal with `Gate::EnforcedDeny`, and no
`RequireApproval`, so no sheet, no hold, no banner. Exit 0: Rules evaluate exactly as today. Any
other exit (1 is a version refusal, `:471-475`), no answer within the bound, or a session file with
`cb` unresolvable: `Deny` in Tervin's own name (correction 7), naming the exit or the absence and the file to fix or `cb end`, the same
fail-closed answer cb's own hook gives an unreadable state (`hooks/pre-tool-use.mjs:17-32`). `cb` is
spawned with cwd = the Thread's cwd and `CLAUDE_PROJECT_DIR` removed, so the session found is the
worktree's (spec 008 gives each Task one), bounded at 2 s because it must fit inside the Claude
hook's 5 s with Rules and the Ledger write still to come, and `cb check` does no git work
(`:460-462`). `permission.denied` carries `authority: Tervin` (Tervin's arbiter refused) and the
`circuit-breaker:` prefix in `reason`; the Context Bundle (spec 028) carries it as `TervinRules`.

**Independent Test**: `an_edit_in_observe_is_denied_by_circuit_breaker_before_any_sheet_opens`
(`crates/tervin-app/src/state.rs` tests): a temporary git repository, `node <cb> init` in it, the
arbiter asked for `Edit` on a file inside; asserts `ArbiterDecision::Deny` whose reason begins
`circuit-breaker:`, `rules.pending` empty, the audit `decided` row's actor `circuit-breaker`, one
`Refused` ledger row. Returns early naming `cb` when the checkout is absent.

- Given OBSERVE, When the agent asks to run `cargo test`, Then cb exits 2 (`shell: "read"`), the
  agent is told cb's reason, and Rules are never consulted.
- Given PATCH, When the agent asks to run `rm -rf ui-dist`, Then cb exits 0 and Rules classify it
  High and open the sheet as today.
- Given a `state.json` of version 1, When any tool is asked, Then the deny names exit 1 and the
  file.
- Given no session file, When any tool is asked, Then cb is not spawned and nothing changes.

### User Story 2 - Tool names reach cb as Bash or Edit, on every host (Priority: P1)

`judge()` passes unknown names (`:982-984`), so a host's raw name must never reach it. The arbiter's
existing `ActionKind` is the one mapping: `Command` → `--tool Bash --command <action>`; `FileWrite`
→ `--tool Edit --path <path>`; `NetworkRequest` and `ToolCall` → `--tool <name>` as given (cb
classifies `mcp__*` write verbs itself, `:146`). The two tables at `state.rs:2294` and `:2550-2552`
are the places a host name is added. Spec 027 hands the arbiter `commandExecution` requests as
`tool_name: "shell"` and `fileChange` as `"apply_patch"` (`specs/027-codex-app-server/spec.md:139-150`);
spec 003 hands it Muse's subject kind as the name, `shell` with `subject.command` and `fileAccess`
with `path` and `access` (`specs/003-muse-runtime/spec.md:137-140`). Today `shell` is not in
`SHELL_TOOLS` and `apply_patch` and `fileAccess` are not in the `FileWrite` arm, so all three would
fall to `ToolCall`, reach cb under their own names and pass as "not a mutation". This spec adds
`shell` to `SHELL_TOOLS` (a host whose `command` is an argv array is joined into one line first),
`apply_patch` to the `FileWrite` arm, and maps `fileAccess` by its `access`: a write is `FileWrite`
(`--tool Edit --path <path>`), a read is `--tool Read`, which cb classifies as a read
(`controller.mjs:118`). Where a host does not ask, cb cannot answer: `codex exec` never asks; app-server
asks when its sandbox would block (027); Muse `promptUnmatched` asks for every unmatched stage
(003). On such a Thread the phase clause gains ` · observed` (`useAgents.ts:550`'s form), read from
the runtime's `native_permission_bridge` level.

**Independent Test**: `host_tool_names_reach_cb_as_bash_or_edit`: a table over (`Bash`, `execute`,
`shell` with a string and with an argv-array `command`, `Edit`, `Write`, `MultiEdit`,
`NotebookEdit`, `apply_patch`, `fileAccess` with a write and with a read `access`,
`mcp__github__create_issue`, `WebFetch`) asserting the argv handed to the spawn.

- Given Codex over app-server in OBSERVE, When a `fileChange` approval arrives, Then cb sees `Edit`
  and the answer is `decline` with cb's reason.
- Given Muse in OBSERVE, When a `shell` approval for `npm test` arrives, Then cb sees `Bash npm
  test`, exits 2, and `approval/decide` sends the `denied` choice, with cb's reason as `feedback`
  when the request `acceptsFeedback` (003).

### User Story 3 - The phase, the record and the staleness, visible (Priority: P2)

The phase clause (Design authority) is refreshed by `cb status --json` whenever the worktree's
`state.json` changes (the file watcher `crates/tervin-app/src/config_watch.rs` already exists for
`agents.toml`) and after every arbiter consult. Review's composed panel draws the record with a
provenance tag per row: **observed in Block <id>** when a Block with this `thread_id`, `command`
equal to the experiment's `command` (or the gate's `evidence` text), `exit_code` equal to the
experiment's `exit` (gate `pass`: 0, `fail`: non-zero) and `started_at` between the last phase change
before the record and the record itself (correction 6) exists (`BlockFilter { cwd_prefix,
command_contains, since, until }`); otherwise **reported by the
agent**. A miss never upgrades. `unknown` stays a row, never a blank. The header reads stale from
`verification.diffHash != treeNow`, both hashes shown. The Verdict note and the merge-queue row draw
`check-stop`'s exit and first line as the words in Design authority and nothing numeric; an exit 0
is never drawn `verified` unless its line is `verified against the current tree`. **Acknowledge**, **Interrupt** and
**End** run `cb <verb>` in the worktree from a click in the panel only: no caller on `tervin ctl`
(`crates/tervin-app/src/ctl.rs`) or the MCP server (`crates/tervin-app/src/mcp_server.rs`), so an
agent cannot reach them through Tervin. Each click appends one Ledger row, `Actor::Human`
(`crates/block-engine/src/run.rs:56-68`), intent the exact `cb` command line, `gate: ungated` (the
click is the consent), `exit_code` observed: a new `append_run` call site, so it is reviewed as a
Ledger change with a written plan, as 013 FR-002 does for its own.

**Independent Test** (`ui/src/surfaces/review`, dom):
`a_cb_gate_is_reported_unless_a_block_with_its_command_and_exit_sits_inside_the_session`: a fixture
`status --json` with gate `unit pass, evidence "cargo test -p rules-engine"`; with a Block
`{thread_id, command: "cargo test -p rules-engine", exit_code: 0, started_at > since}` the row reads
`observed in Block b17`, without it `reported by the agent`. Also
`a_verification_whose_diff_hash_is_not_tree_now_reads_stale`,
`check_stop_draws_three_words_and_never_a_percentage`,
`an_exit_zero_that_says_unverified_is_never_drawn_verified`, and
`the_person_only_verbs_are_absent_from_ctl_and_the_mcp_server` (greps the two command tables).

- Given a session in VERIFY with `unit` recorded `unknown` with evidence and the final message
  saying "not verified", When the Task reaches the merge queue, Then cb exits 0 with `unverified,
  and the report says so`, the row reads `honestly unverified: unit, and the report says so`, and
  the queue does not stop.
- Given `check-stop` exit 2, When the queue reaches the row, Then it reads `unsupported: <line>` and
  the queue is `stopped` with the row named (013 US2).
- Given the tree moved after the gates, When Review opens, Then the header reads `stale`, both
  hashes, and every gate row keeps its result.

### User Story 4 - Claude Threads with the plugin installed (Priority: P3)

With the plugin in the user's Claude profile, its `PreToolUse` hook (`hooks/hooks.json:5`) runs
beside Tervin's and either may deny. Tervin consults `cb` itself regardless, so the Ledger records
Tervin's deny once, attributed to cb; a deny only the plugin's hook issued is credited to Claude
Code as `ProviderNative` when the stream shows it (spec 029). Tervin installs no copy of its hooks.

**Independent Test**: `TERVIN_LIVE_CLAUDE=1`,
`a_claude_thread_in_observe_cannot_edit_and_the_ledger_says_circuit_breaker_once`: a real Thread in
a temporary repository after `cb init`, asked to edit a file; the file is unchanged; exactly one
`Refused` row, actor `circuit-breaker`.

## Requirements

- **FR-001**: `TervinArbiter::decide` consults `cb check` before `RulesEngine::evaluate` when a
  session file is reachable from the Thread's cwd; exit 2 denies without a sheet; exit 0 defers to
  Rules; anything else, a timeout at 2 s, or an unresolvable `cb` denies in Tervin's name and says why. `cb` is
  `locate("cb")` and `spawn_name` (`binaries.rs:282`). The deny is audit `actor` and `authority`
  `circuit-breaker` plus a Ledger refusal `Gate::EnforcedDeny`. Rules-engine policy is untouched;
  the arbiter in `tervin-app` changes (plan and adversarial review per `CLAUDE.md`).
- **FR-002**: a cb gate or experiment is drawn `reported by the agent` unless the Block join in US3
  matches; the join key is (a Thread's Block in this worktree, command text, exit code, `started_at` in the phase the record was made in, correction 6).
- **FR-003**: the tool-name mapping is the arbiter's `ActionKind`; `shell` joins `SHELL_TOOLS`,
  `apply_patch` joins the `FileWrite` arm, and `fileAccess` maps by `access`; no host's shell or
  file-write name reaches `cb` unmapped (US2). Other names reach cb as given and pass unless cb
  names them (`:146`), so for those cb adds nothing and Rules alone decide.
- **FR-004**: the phase is drawn only in the slots in Design authority, as a clause of the action
  text; absence is silence when no session exists, a sentence when `cb` is missing or the state
  version is foreign.
- **FR-005**: `check-stop` is drawn as `verified against the current tree`, `honestly unverified`,
  `unsupported`, chosen from the exit and cb's first line together (exit 0 also answers the honest
  unknown once the report says so), with `stale` and both hashes when the verification's hash is not
  `treeNow`; never a percentage.
- **FR-006**: `acknowledge`, `interrupt` and `end` fire on a click in Review only and are absent
  from `tervin ctl` and the MCP server.
- **FR-007**: an agent `FileWrite` under `.claude/circuit-breaker/` is at least `RequireApproval` in
  Rules, because `judge()` ignores `--path` and the agent can otherwise rewrite the session it is
  governed by (`README.md:296`). This is a rules-engine policy change: plan and adversarial Codex
  review before code.
- **FR-008**: the Settings row carries the evals sentence; nothing else in Tervin describes
  circuit-breaker's effect.
- **Key entities**: `cb` session (`state`, `since`, `diffHash`, `verification { diffHash, gates }`,
  `hypotheses[]`, `experiments[]`, `log[]`, `treeNow` on read); `ArbiterRequest`, `ArbiterDecision`,
  `AuditRecord`, `Block`, `Gate`.

## Success Criteria

- **SC-001**: the same `Edit` in OBSERVE is denied with cb's reason and no sheet on a Claude Thread
  today, and on Codex app-server and Muse Threads once 027 and 003 land; on `codex exec` the phase
  clause reads `· observed` and no deny is claimed.
- **SC-002**: a transition in the worktree is reflected in the phase clause within one `cb status
  --json` read of the file change; the chip never names a phase the file does not hold.
- **SC-003**: no row in Review, Verdict, Runs or the Ledger draws a cb gate, verdict or log entry as
  Tervin's own; every record row carries `reported by the agent`, `observed in Block <id>` or
  `recorded by circuit-breaker`.
- **SC-004**: every absence is a sentence: no `cb`, no session, foreign version, stale verification,
  gate not recorded.
- **SC-005**: `cargo test -p tervin-app` runs the real `cb` when present and says so when absent;
  `the_cb_contract_tervin_depends_on_still_holds` asserts `check` exits 2 after `init`,
  `check-stop` exits 2 with no verification, and a session whose only outstanding gate is `unknown`
  with evidence exits 3 without `--message` and 0 with `unverified, and the report says so` when the
  message says "not verified", so a cb release that moves the contract fails here first.

## Assumptions

- circuit-breaker stays at the exit and field contract of 0.2.0 (`97f63ab`); the test in SC-005 is
  the tripwire.
- Tervin reads cb's state only through `cb status --json`, never by parsing `state.json` itself, so
  cb's version refusal is the one reader's.
- `DecisionAuthority` is not extended; cb's attribution is the audit row's `actor` and `authority`
  and the reason prefix, the smallest honest form, touching no bound list.
- Whether Claude Code fires `PreToolUse` for subagent tool calls is unverified (research); an edit
  that never reaches the hook is one cb cannot refuse through Tervin, nor through its own hook.

## Changes outside this repository

None required. Optional in circuit-breaker: `cb check --json`; today stdout is the whole reason
(`:1878`) and that is relied on.

## Decisions for the owner

- The phase is a clause of the `Doing` text (D:1117, D:180, D:1280) because the inspector has no
  phase row; a dedicated row is a design gap to draw in Claude Design, and the spec moves to it then.
- The Review "Circuit breaker" panel is composed from `Rows` with no design behind it (design gap);
  its header, rows and three buttons are named above for the owner to draw.
