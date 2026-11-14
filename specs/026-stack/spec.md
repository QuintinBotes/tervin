# Feature Specification: The review and build stack inside Tervin

**Feature Branch**: `026-stack` | **Created**: 2026-11-03 | **Status**: Draft (rewritten 2026-11-03 against `4a5c3a9`)
**Input**: QuintinBotes/claude-stack (`stack` 0.2.0, private, two commits, no CI) and the `quintinbotes`
marketplace (QuintinBotes/claude-plugins: review-voice, circuit-breaker, orbit, swarm, unknot, publish-guard).
`docs/research/2026-11-03-factory/best-of.md` §7 and §10 are binding (ruling 15): publish-guard's fail-closed scan of everything a
publish carries, and the stack's one rule, a finding counts only once a person or an observed run confirmed
it. Factory plan wave 3 (`docs/superpowers/plans/2026-11-03-v3-factory-plan.md:39`), after 001, 004 and 006.

## Context

Checkouts are under `~/Projects/<repo>`; Tervin paths are the tree at `4a5c3a9`. Hosts on 2026-11-03: Claude
Code 2.1.317, Codex 0.163.0, Muse 1.4.14, rtk 0.51.0. Nothing was run but `--version`, `--help`, `plugin
list --json` and `git log`.

**The stack** (`claude-stack/plugins/stack`). `/stack:review` chains Graphify, Ponytail, pstack's thermonuclear
review, review-voice, Orbit and Unknot (`skills/review/SKILL.md:3,8-11`); its rules: every finding names a concrete
failing case, a subagent's candidates are verified before they count, nothing is pushed, merged or posted without
the person (`:46-48,75-80`). `hooks/hooks.json` runs `${CLAUDE_PLUGIN_ROOT}/bin/stack-session` on SessionStart,
placeholder unquoted (004 FR-001 quotes it). `bin/stack-session` injects a reminder and keeps `graphify-out/graph.json`
current: current when `graphify-out/.stack-graph-head` equals `HEAD` (`:13-16,77`); otherwise it appends
`/graphify-out/` to `.git/info/exclude` (`:54-60,81`), writes `.stack-build.lock` with the child's pid (`:82-100`),
starts `nice -n 10 graphify update` detached with `stdio: "ignore"` (`:95-98`) logging to `.stack-build.log`, and
removes a lock whose pid is dead at the next session (`:84-87`). Opt-outs: `.stack-no-graphify` or `STACK_GRAPHIFY=off`
(`:67`). `bin/stack-setup [--dry-run] <dir>...` adds five marketplaces (`:12-18`), installs six plugins (`:19-26`),
installs `rtk` through Homebrew and `graphifyy` through `uv`, and adds one `PreToolUse` hook on `Bash` running
`rtk hook claude` (`README.md:56-60`); `--dry-run` prints every command as plain text and changes nothing (`:6`).

**RTK.** The owner's `~/.claude/settings.json:3-14` carries that hook. It answers `allow` with `updatedInput`
(`{"permissionDecisionReason":"RTK auto-rewrite","updatedInput":{"command":"rtk git status"}}`, observed 2026-11-03,
`docs/research/2026-11-03-factory/reviewvoice-stack-plugins.md` §2). Claude runs an event's matching hooks in parallel, combines decisions as `deny >
defer > ask > allow`, evaluates permission rules against `updatedInput`, and does not document how two `updatedInput`
answers combine (`docs/research/2026-11-03-factory/host-claude.md` §2).

**Tervin's Claude gate.** One exec-form `PreToolUse` hook, `matcher: "*"`, added with `--settings`
(`crates/agent-runtime/src/claude/hooks.rs:155-176`); deny is exit 2 with the reason on stderr, else nothing
(`:117-120,565-588`); `HOOK_TIMEOUT_SECS` 5, `HOLD_BUDGET` 3.5 s (`:55,75-76`). `build_args` passes
`--include-hook-events` and never `--setting-sources` (`claude/mod.rs:361-372`; grep of `crates/` is empty). The
normalizer keeps each user hook run as `hook_name`, `hook_event`, `exit_code`, `outcome`, `stderr`
(`claude/normalize.rs:633-658`), never its stdout. So Tervin's hook is shown the original command, a Tervin deny
still wins, and the Ledger row names a command that may not be the one that ran.

**publish-guard** (`claude-plugins/plugins/publish-guard`, 0.1.2). `hook claude` reads the PreToolUse JSON on stdin
and prints `{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason"}}`, `{"systemMessage"}` or
nothing, exit 0 even after a crash, which is a deny (`lib/cli.mjs:183-190`; `lib/claude.mjs:1013-1021`). Matchers
`Bash|Monitor` and `^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]`, exec form, timeout 120 (`hooks/hooks.json:6-21`; Muse rejects
the `args`, 004 FR-001). It parses heredocs, `--body-file`, `$(cat FILE)` and `gh api` base64 and denies a body piped
from a program (`README.md:62-71`), scans every commit a push would publish (`:77-80`), fails closed, says "nothing
is protected" once with no config, never answers allow (`:86-91`), and denies past its 90 s budget with "Push from a
terminal instead" (`:92-95`). Findings never contain the term; `███` marks a match (`cli.mjs:27`; `README.md:43-49`).
Config is `$PUBLISH_GUARD_CONFIG` or `~/.config/publish-guard/config.json` (`README.md:123`). Research saw its hook deny
a read-only `sed | grep` whose pattern held `git push` as text (`docs/research/2026-11-03-factory/best-of.md` §7): the scan may run only when the
classifier says the action publishes.

**Tervin's publishing classification.** A plain `git push` yields no finding: the `push` arm emits only for `--force`
and `--force-with-lease` (`crates/rules-engine/src/classify.rs:607-635`). `RiskCategory::Publishing` covers
`npm|pnpm|yarn|cargo publish`, `twine upload`, `gem|docker|podman push` and `gh` only when an argument is `release`
(`:828-836,841`; `tervin-core/src/risk.rs:63`). `gh pr create`, `gh api` writes and GitHub MCP tools are not
publishing today.

**Where Rules are consulted.** An agent tool call on a gated host reaches the arbiter, which renders the action string
and `ActionKind` (`crates/tervin-app/src/state.rs:2544-2556`); a trigger, a `.tervin/` step and `tervin ctl` reach
`evaluate_action` (`commands.rs:2506-2531`, `Asker` `:2427`). A command typed in a pane is never held: its Ledger row
says `observed` (`ui/src/lib/strings.ts:381`). Blast radius is lexical (`rules-engine/src/blast.rs:11-24`), drawn under
`approval-blast-paths` (`ui/src/components/ApprovalSheet.tsx:497`), where 021 US1 puts Unknot's fan-in. Codex has no
gate (`agent-runtime/src/codex/runtime.rs:10-12`) until 027; Muse is 003; 022's rule holds: deny wins on both sides,
neither side allows. A Block carries `command`, `exit_code`, `thread_id` (`block-engine/src/model.rs:178-194`); an
`AuditRecord` carries `actor`, `action`, `decision`, `authority`, `detail` (`block-engine/src/store.rs:2514-2526`); a
`SealedRun` with an `external` actor is drawn "<tool> (self-reported)" (`ui/src/surfaces/runs/useRuns.ts:12-19`).

**Hosts and Settings.** Settings has nine section ids and no plugin listing (`ui/src/surfaces/settings/useSettings.ts:57-66`);
004 US3 draws per-host rows in the Context panel from the three `plugin list --json` commands. Claude (`$CLAUDE_CONFIG_DIR`, `~/.claude` when unset)
lists stack 0.2.0 read in place, publish-guard 0.1.2, ponytail 5.1.0, pstack 0.9.82, graphify 1.0.0; Codex lists the
same five at ponytail 5.3.2 and pstack 0.9.126; Muse lists stint 0.2.0 only. `graphify` resolves on the login PATH.
Muse validates stack `full`, publish-guard `invalid` (`docs/research/2026-11-03-factory/agent-plugins.md` §4). `system_load.rs` counts only
descendants of this process (`crates/tervin-app/src/system_load.rs:10-16`), so a detached build is invisible to it.
swarm has no local clone and is out of scope.

**Siblings.** 004 (plugin rows, install sequences, hook shape), 013 (Review's stacked page, the merge queue, the PR
path that runs this scan), 018 (`LaunchDraft.purpose`), 020 (review-voice lane), 021 (blast radius is Unknot's;
Graphify is a freshness line only), 022 (arbiter composition, tool-name mapping), 027 and 003 (the gates on Codex
and Muse), 029 (what Tervin ships to other hosts' hooks).

## Design authority

`D:n` is a line of `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `7525980`. Every row here
is the shared section (D:281-283) and row (D:286-298) with defaults D:1277 and D:1472.

- **Approval sheet and the graph inspector's gate rows** D:938-940: `Command`, `Classified`, `Verdict`, `Answered
  in`, `Deadline kind`, `Ledger`. No scanner row: a design gap. A publish-guard result is one row after
  `approval-blast-paths`, id `approval-publish-guard`: tag `publish-guard` in D:1392's red on a finding, mono `main`
  the redacted first line verbatim, `sub` the rest; the no-config case is D:1430's amber `Partial` pill with the
  plugin's own sentence. No row when the classifier did not say it publishes.
- **Ledger entries** D:1391-1395: a scan deny is tag `Refused` (D:1392), `sub` "publish-guard 0.1.2 found N; Tervin
  observed exit 0 and the JSON. The command never ran."; a pane-typed push stays `Observed` (D:1393). **Runs trace**
  D:1348-1353: the `refused` sub (D:1351) reads "publish-guard found N. The command never ran."; a tool call a user
  hook rewrote carries US2's sentence in its sub.
- **Review** is 013's stacked page (D:1369-1387). The lanes section is a design gap composed from the section and
  row: title "Checks, per the stack", between Overlap (D:1379) and Merge queue (D:1380); actions "Run Ponytail", "Run
  Thermonuclear" (28px, D:282); a finding row: tag the lane, mono `main` `path:line`, `sub` the text, `note` "failing
  case: <text>", `pill` `candidate` in D:1383's grey, `verified` green, `dropped` muted, pulsing only while the lane's
  Thread is live (013's rule); buttons `Verify`, `Drop`, `Fill a pane with the failing case` (32px, D:298). Empty
  (gap): "No lane has run on this diff. Run one above."; a host without the plugin: "Ponytail is not installed on
  <host>; Settings lists the install sequence (spec 004)."
- **Settings, Context panel** D:1451-1455: 004's per-host rows. The `stack` row's `sub` is US4's graph line; `rtk`
  and `graphify` are tool rows beneath with `binaries::Located` sentences; "Setup plan for <dir>" is a section of
  `stack-setup --dry-run` lines at weight 400 (D:1386's form) whose action "Run setup" is 004 US4's listed sequence.
  D:1442 is spec 006's allowlist and is not touched.
- **Launch modal** D:414-456 gains nothing: keeping a user's hooks out of a Thread is a profile's `extra_args`
  (`claude/mod.rs:361`), shown where profiles are.

## User Scenarios & Testing

### User Story 1 - publish-guard inside Rules on every held publish (Priority: P1)

When the classifier says an action publishes, the arbiter hands publish-guard the PreToolUse JSON its hook would read,
before any sheet opens, on every route Tervin holds: an agent tool call on Claude, on Codex through 027, on Muse through
003, on an ACP agent; a `.tervin/` step; a trigger; `tervin ctl`. `classify.rs` gains `Publishing` findings for `git
push` in every form, `gh pr|issue|release|gist|repo|label|api` write verbs, and a tool call whose name matches
`^mcp__.*[Gg][Ii][Tt][Hh][Uu][Bb]`; `sed | grep 'git push'` has program `grep` and no finding.
`crates/tervin-app/src/publish_guard.rs` spawns `node <install path>/bin/publish-guard hook claude` through
`tervin_core::binaries`, the install path from the Claude host's `plugin list --json` `installPath` (004 US3) or the
Settings path row, stdin `{hook_event_name, tool_name, tool_input, cwd}` as `hooks.rs:808-809` receives it; on a
non-Claude host `tool_name` is 022 US2's mapping (`shell` to `Bash`; MCP names as given). stdout decides: `deny` turns
`Allow` or `RequireApproval` into `Deny` with the redacted reason; `systemMessage` is drawn in the sheet; nothing means
no row; the exit code is not the verdict. The budget is the hold that remains: what is left of `HOLD_BUDGET` inside a
Claude hook, else 90 s, the plugin's own; past it, deny with the plugin's sentence "push from a terminal instead, where
the git hooks have no time limit". The `AuditRecord` row has `authority = "publish-guard <version>"`, `decision =
"denied"`, `detail` the redacted first line. A clean scan is not an approval: the risk sheet still runs. A pane-typed
push is observed, never scanned; its row says so, and Settings offers `publish-guard install-git-hooks` as a picker fill.

**Independent Test** (`crates/tervin-app/tests/publish_guard_gate.rs`): resolve `node` and the plugin binary through
`binaries`, return early naming the arm when absent. `PUBLISH_GUARD_CONFIG` names a temp config with `protected_owners:
["tervin-test-owner"]` and a terms file holding `SECRETWORD`; a temp repository with `origin` at
`https://github.com/tervin-test-owner/x.git` and one commit whose message holds the term; no network, no push executes.
The arbiter answers `git push origin main` with `Deny`, the reason contains `███` and not `SECRETWORD`, the audit row's
authority is `publish-guard`. `gh pr create --body-file b.md` with the term in `b.md` denies. `printf 'git push' |
grep push` has no `Publishing` finding and its decision is byte-identical with the module absent. Without a config the
decision is unchanged and the sheet carries the no-config sentence. A scanner stub that sleeps past the budget denies
with the terminal sentence.

- Given a Claude Thread whose agent asks to push a commit holding a private term, When the hook reaches the arbiter,
  Then the agent reads a denial naming the terms file line and `███`, no sheet opens, and the Ledger row is `Refused`
  with publish-guard as authority.
- Given a trigger's `gh release create` on a clean tree, When the scan prints nothing, Then the existing
  `publishing.release` sheet opens exactly as today.
- Given a person typing `git push` in a pane, When it runs, Then the Block and its `observed` row are what Tervin
  draws, and no scan ran.

### User Story 2 - The Ledger says what Tervin's hook was shown, and what another hook rewrote (Priority: P1)

**First task, a measurement** (`the_real_cli_honours_a_refusal`'s pattern, `hooks.rs:983-987`, behind
`TERVIN_LIVE_CLAUDE=1`): `CLAUDE_CONFIG_DIR` at a temp directory whose `settings.json` holds a `PreToolUse` hook on
`Bash` printing `allow` with `updatedInput.command = "touch REWRITTEN"`; the prompt asks for `touch ORIGINAL`; the test
records which file exists, Tervin's `ArbiterRequest` action, and the raw `hook_response` for that hook. Two facts come
out: whether `hook_response` carries the hook's stdout, and whether Tervin's `--settings` hook still loads when the
profile's `extra_args` carry `--setting-sources ""` (Orbit's workers pass that pair, `orbit-unknot.md:38`; unverified).

Then, in `claude/normalize.rs`: when `hook_response` carries stdout, `hook_runs` gains `updated_input: Option<Value>`,
the Ledger row's `detail` reads "rewritten by hook `<name>` to `<command>`" and the trace row draws both commands; when
it does not, every tool call on which a non-Tervin `PreToolUse` hook answered with exit 0 carries "as shown to Tervin's
hook; your `<name>` hook answered on this call and may have rewritten it". No row draws a rewritten command as the one
assessed. A profile whose `extra_args` carry `--setting-sources` is the only way to keep user hooks out of a Thread,
written by the user in `agents.toml` and shown in Settings; if `--settings` does not survive it, that profile is refused
at launch with "Tervin's gate would not load under `--setting-sources`; remove it from the profile". Tervin adds no
flag of its own.

**Independent Test** (`normalize.rs`): a recorded stream with a `hook_response` for `rtk hook claude` beside a
`tool_use` for `git status` yields a trace row containing "as shown to Tervin's hook" and the hook's name; with stdout
in the recording, the row names `rtk git status` as the rewrite; a stream whose only hook is Tervin's own yields
neither sentence.

- Given RTK in the user's settings, When an agent runs `git status`, Then a Tervin deny of that call still denies (deny
  outranks allow) and the row names the hook that rewrote it.
- Given a profile with `--setting-sources ""` and the measurement positive, When launched, Then the Thread panel lists
  no user hook run and Tervin's gate is `Supported` after its first call.

### User Story 3 - Review lanes with a verification state (Priority: P1)

Two lanes, Ponytail (`ponytail:ponytail-review`) and Thermonuclear (`pstack:thermo-nuclear-code-quality-review`), both
Claude-format plugins that Claude and Codex list and Muse does not. review-voice is 020's lane, Unknot's reach is
021's, and the stack's Graphify blast-radius step is not reproduced. "Run <lane>" is `task_launch` with
`LaunchDraft.purpose = "check"` (018 FR-004's `purpose` gains the arm): the routed host (002) restricted to hosts whose
`plugin list --json` lists the plugin, the Task's worktree, `disallowed_tools` set to write, edit and shell tools, a
prompt of the skill invocation, the diff scope and "answer with one JSON object matching this schema", the vendored
`lane-findings.schema.json` being `findings[{path, line, text, failing_case}]`. The last assistant message is parsed; a
parse failure is one raw row pointing at the Run. Every finding lands `candidate`. `verified` is set by a person's
click or by a Block join: a Block in this project, started after the lane's run, whose `command` equals the row's
`failing_case` and whose `exit_code` is non-zero, drawn "observed in Block <id>, exit N". `Fill a pane with the failing
case` fills and never runs. Only `verified` rows reach 013's Send back note and 020's finding row; `candidate` and
`dropped` never leave Review and are never posted. Each row says "per <lane> on <runtime> <version>, run <id>"
(reported); the state is Tervin's (observed). Rows persist in `tervin-work` as `lane_findings` (`id, task_id, run_id,
lane, path, line, text, failing_case, state, verified_by, at`) in the schema step 013 FR-002 opens.

**Independent Test** (`ui/src/surfaces/review/review.lanes.dom.test.tsx`): two fixture findings draw two `candidate`
rows and no bar; `Verify` on one yields `verified` by `person`; a recorded Block with the other's `failing_case` and
exit 1 yields `verified` with the Block id; the Send back composer offers exactly the verified rows.
`crates/tervin-app/tests/lane_findings.rs`: a recorded last message parses to two rows, a malformed one to one raw row,
the Block join on a real store matches on command text and exit code and misses on exit 0.

- Given a Task in Review on a Claude Thread, When Run Ponytail is pressed, Then a read-only Thread starts in the
  worktree and its rows arrive `candidate` under the lane's name.
- Given Muse as the routed host, When Review opens, Then the lane row says Ponytail is not installed there and names
  004's install sequence; no control is dimmed.

### User Story 4 - The stack per host, and its background build as an observation (Priority: P2)

004 US3 draws the rows; this spec fills the `stack` row's `sub` from files and `git-service`'s HEAD,
never by running the stack's own scripts: "graph current at
<head7>" when `.stack-graph-head` equals `git rev-parse HEAD`; "graph stale, built at <stamp7>, HEAD <head7>" otherwise;
"graph being rebuilt by pid <N>, not a Tervin process, since <lock mtime>; log ends: <last line of .stack-build.log>"
when the lock's pid is alive (`kill(pid, 0)`, EPERM counting as alive, as `stack-session`'s `alive` checks,
`:35-41`); "stale lock from pid <N>; the next session clears it" when it is not; "no
graph; `/graphify` builds one" without `graph.json`; "builds off for this repository" on `.stack-no-graphify`. No bar:
a build has no denominator. `rtk` and `graphify` rows come from `binaries::locate` and `--version`, `Unproven` never
collapsed into `NotInstalled`. "Setup plan for <dir>" runs `stack-setup --dry-run <dir>` through `run_briefly` and
lists its lines; "Run setup" composes a `StepRunRequest` of exactly those lines through 004 US4's path. A Thread's
`hook_response` for `stack-session` is drawn in the Thread panel as today (`docs/AGENTS.md:493-502`) with "it may have
started `graphify update` and appended to .git/info/exclude; Tervin did not gate it". `crates/tervin-app/src/stack.rs`
holds `graph_state` and IPC `stack_status`, `stack_setup_plan`.

**Independent Test** (`ui/src/surfaces/settings/settings.stack.dom.test.tsx` on a temp repository): stamp equal to HEAD
draws "current"; unequal draws "stale" with both hashes; a lock holding the test's own pid draws "being rebuilt"; a
lock holding a dead pid draws "stale lock"; `grep -rn "graphify update\|stack-setup " crates ui/src` finds no spawn
outside `stack_setup_plan`'s `--dry-run`.

### Edge Cases

- publish-guard absent on every host: the sheet row reads "publish-guard is not installed; `claude plugin install
  publish-guard@quintinbotes`"; nothing is scanned and nothing claims it was.
- A push inside a Claude hook with 1 s of hold left: the scan is not started and the call is denied with the terminal
  sentence, the deny the plugin itself makes past its budget.
- A lane Thread on Codex before 027: its row says "observed"; `disallowed_tools` are drawn as requested, not enforced.
- A worktree Thread: `.git/info/exclude` is the main repository's; the sentence names that path.

## Requirements

- **FR-001**: `classify.rs` gains `Publishing` findings for `git push` (all forms), `gh` write verbs and GitHub MCP
  tool names; a plain push's level is set in the plan under adversarial review (CLAUDE.md: rules-engine policy).
- **FR-002**: `publish_guard.rs` runs only on a `Publishing` finding, hands the hook JSON to `hook claude`, reads
  stdout, converts a `deny` before any sheet, writes `authority` and `detail`, honours the remaining hold; the
  arbiter and `evaluate_action` are its two callers.
- **FR-003**: The Ledger never draws a rewritten command as the one assessed; the normalizer records `updated_input`
  when the stream carries it and the "as shown" sentence otherwise.
- **FR-004**: `LaunchDraft.purpose` gains `"check"`; lane Threads are read-only by `disallowed_tools`; `lane_findings`
  lands in 013's schema step; IPC and schema changes get a plan and an adversarial review.
- **FR-005**: Nothing in Tervin spawns `graphify`, `rtk`, or `stack-setup` without `--dry-run`; graph state is read
  from the three files.
- **FR-006**: `docs/ARCHITECTURE.md` names `publish_guard.rs` and `stack.rs`; every IPC command has an `invoke()`
  caller in the same commit (`docs.cratemap.test.ts`, `ipc.registered.test.ts`).
- **Key Entities**: `ScanOutcome = Clean | Found { reason_redacted } | NoConfig { sentence } | NotInstalled | TimedOut
  { budget }`; `LaneFinding { id, task_id, run_id, lane, path, line, text, failing_case, state: candidate | verified |
  dropped, verified_by: person | block:<id> }`; `GraphState = Current { head } | Stale { stamp, head } | Building
  { pid, since, last_log_line } | StaleLock { pid } | Absent | Off`.

## Success Criteria

- **SC-001**: Every held publish on every gated route is scanned when publish-guard is installed, and a finding
  denies with a reason holding no term, by test.
- **SC-002**: A pane-typed push is never drawn as scanned, gated or clean.
- **SC-003**: On a recorded stream with a rewriting hook, every affected row carries the rewrite or the "as shown to
  Tervin's hook" sentence, and a Tervin deny on that call still denies live.
- **SC-004**: No lane row leaves Review unverified; the risk, reach and widening DOM is identical with and without
  lane rows.
- **SC-005**: `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`, `pnpm lint`, `pnpm
  typecheck` pass with the new modules named and the IPC callers present.

## Assumptions

- `publish-guard hook claude` resolves the repository from the payload's `cwd` as under its own hook; US1's test
  asserts it. `stack-setup --dry-run` writes nothing (`README.md:53`); not run here.
- Codex runs a Claude plugin skill by its `/plugin:skill` name; unverified, and a lane on Codex stays observed until
  027 regardless.
- Whether `hook_response` carries stdout, and whether `--settings` survives `--setting-sources ""`, are US2's
  measurement; the spec holds either answer.

## Changes outside this repository

- `~/Projects/claude-stack`: the quoted placeholder and the root manifest are spec 004's; the graph build becomes
  opt-in per repository (factory plan line 74); the hook's reminder is unchanged.
- `~/Projects/claude-plugins`: publish-guard's hook to shell form is 004 FR-001; nothing else.

## Decisions for the owner

1. Scan at push only (default; the push scan covers every reachable commit) or also at `git commit`, which costs a
   node spawn per agent commit and catches the term earlier.
2. The lanes section's place in Review (between Overlap and Merge queue by default) and its drawing in Claude
   Design: the design has no checks section.
3. Whether the stack's graph build moves to opt-in, as the factory plan says, or stays opt-out as `stack-session:67`
   ships it.
