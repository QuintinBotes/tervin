# Implementation Plan: The review and build stack inside Tervin

**Branch**: `026-stack` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/026-stack/spec.md`, checked against the tree at `2336885` (`plans-001-013-014-015`), and
against claude-stack as it stands on 2026-11-15 (below).

## Summary

Four pieces stand alone and are built first: the Ledger saying what Tervin's hook was shown when another
hook may have rewritten the call (US2, after one live measurement); the classifier naming `git push`, `gh`
write verbs and GitHub MCP tools as publishing (FR-001, under review); a partner run as a child process
Tervin starts from a sheet, behind `evaluate_action`, with its exit status turned into one sentence and its
`last.json` read against the wrapper's two schemas as self-reported (US5 to US8); and the stack's health
as `stack-doctor`'s own lines (US4). publish-guard (US1's scan) cannot be checked on this machine and waits.
The Ponytail lane and the Block join (US3) wait on specs 018 and 043, which have a spec only.

Protected, each covered by one `review-gate.md` (T002): the classifier's new `Publishing` findings and the
level of a plain push (rules-engine policy); `publish_guard.rs` as a step of the arbiter and of
`evaluate_action`; the normalizer's `updated_input` and the Ledger `detail` written from it; six new IPC
commands (`stack_status`, `stack_doctor`, `partner_check`, `partner_launch`, `partner_stop`,
`partner_answer`); a sealed Run per partner process (the ledger, owner decision 2); and one new outbound
row, `stack-partner`, which reaches OpenAI or Meta through its child.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for the approval card, Review, the
Board card, History and Settings.

**Primary Dependencies**: none new. `serde` with `deny_unknown_fields` mirrors the two partner schemas.

**Storage**: none new. A partner process's record is a sealed Run in the existing ledger (decision 2). The
Task's `branch` and `worktree` columns exist (`crates/tervin-work/src/model.rs`) and are written as for a
launch. No board or workspace schema step.

**Testing**: `/bin/sh` stand-ins named `codex` and `muse` on a temporary PATH, answering `--help` with the
flags the wrapper probes (`CODEX_FLAGS`, `MUSE_FLAGS` in `bin/stack-partner`) and recording their argv and
environment; the real `stack-partner` and `stack-doctor` when a claude-stack checkout is present, an early
return naming its absence otherwise; real temporary repositories; a recorded Claude stream for the
normalizer; the live hook measurement behind `TERVIN_LIVE_CLAUDE=1`; a live partner review behind
`TERVIN_LIVE_PARTNER=1` (needs the partner's login and quota).

**Constraints**: Tervin never sets `STACK_PARTNERS`, `STACK_MUSE_CONTRIBUTOR`, `STACK_PARTNER_STATE`,
`STACK_PARTNER_MAX_DIFF`, `STACK_PARTNER_ROUTING` or `CLAUDE_CONFIG_DIR` for the child (owner decision of
2026-11-14: `STACK_PARTNERS` comes from the login shell, passed through, never set or widened); a partner
starts only from the sheet; nothing from `last.json` or the wrapper's stdout is drawn as observed; Tervin
spawns no stack script but `stack-doctor`, `stack-partner check|review|implement` and, by default,
`stack-graph status`; no third-party code in Tervin's process.

**Scale/Scope**: three new modules (`crates/tervin-app/src/partner.rs`, `stack.rs`, `publish_guard.rs`),
edits to `classify.rs`, `claude/normalize.rs`, `runtime.rs` (`HookRun`), `state.rs`, `lib.rs`; five
surfaces after spec 048; `docs/ARCHITECTURE.md`, `SECURITY.md`.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | Every line from `stack-partner`, `stack-doctor`, `stack-graph` and `last.json` is drawn as that tool's report; observed is limited to exit status, branch tip, `git-service` paths, a live pid and files read; a reported check never meets a criterion; a Partner is `Partial` until a run Tervin started is seen. |
| II Real-thing testing | Pass | The real wrapper and doctor when the checkout exists; real repositories and process groups; stand-ins only for the paid partner CLIs, with a gated live run. |
| III Consent | Pass | The sheet shows the whole command line, the vendor, what is sent, and the wrapper's ledger file before Confirm; an `Allow` from Rules does not skip it. |
| IV Gate integrity | Pass with required review | Classifier, arbiter step, normalizer-to-Ledger, six IPC commands, a sealed Run, an outbound row: T002 before every `[REVIEW]` task. Claude's hook still answers only `deny` or `defer`. |
| VII One list | Pass | The meaning of "graph current" stays the stack's (`lib/graph.mjs`), read through `stack-graph status`, not re-derived (default of T045). |
| VIII Smallest change | Pass | `evaluate_action`, `run_briefly`, `binaries::locate`, `GitService::worktrees` and the sealed Run are reused; no findings table here (043 owns it). |

## Sibling tools read on 2026-11-15

| Tool | What was read | Version |
|---|---|---|
| claude-stack | `~/Projects/claude-stack`, local `main` at `45eee9e` (2026-11-14, the 0.5.0 merge; its tree equals `73c1c41`, the spec's revision); `origin/main` at `690e1df` (2026-11-15) | `stack` 0.5.0 local, **0.6.0 on `origin/main`** (`plugins/stack/.claude-plugin/plugin.json`) |
| `stack-partner`, `stack-doctor`, `stack-graph`, `lib/graph.mjs`, `bin/stack-session`, the two schemas, `hooks/hooks.json`, `git-hooks/stack-hook` | read with `git show` and `git diff 45eee9e origin/main`; none was run | 0.6.0 |
| rtk | `/opt/homebrew/bin/rtk --version` | 1.2.0 (spec: 0.51.0) |
| graphify | `~/.local/bin/graphify --version` | 0.9.108 |
| gitleaks, trufflehog, jq, node | `which` only | on PATH (`node` v26.13.1 by its path); versions not read |
| codex, muse | `which` only: cmux CLI shims | `--version` was refused in this session; not read |
| claude | `which` only | `plugin list --json` not run; spec 004 T001 captures it (2.1.325 shape) |
| publish-guard | no `~/Projects/claude-plugins`, no `~/.claude/plugins/cache` | **not available to check** |

### Drift from 0.5.0 to 0.6.0 that this plan follows

1. **`stack-partner`** gains modes `accept <run>`, `reject <run> --reason <code>`, `stats`, `route implement`
   and `check --planted`, and the option `--retry`. Each mode now refuses an option it does not take
   (exit 2). Tervin spawns only `check`, `review` and `implement`, and never `--planted` (ten paid reviews).
2. **Two new exit codes.** 8: the partner was unavailable earlier in this session (quota or login) and is
   skipped for four hours or until a new session, unless `--retry`. 9: the ledger could not be read or
   written, or no run id could be taken. And 4 now also covers a partner the time-limit command could not
   start (125 to 127). US8's table gains rows 8 and 9.
3. **The state directory gains the run's random part**: `<STATE>/<repo>-<agent>-<slug>-<8 hex>`. The branch
   `partner/<agent>/<slug>` and the worktree path are unchanged, so they are still known before the run; the
   state directory is not, and is found from the `run: <id>` line the wrapper prints (the id ends with the
   same 8 hex), or by the one directory matching `<repo>-<agent>-<slug>-*`.
4. **A ledger in the user's Claude config.** Every run that reaches the partner appends one line to
   `${CLAUDE_CONFIG_DIR:-~/.claude}/stack/partner-ledger.jsonl` (ids, counts, outcomes; no prompt, diff,
   path or repository name). A run Tervin starts therefore writes into the user's Claude config. The sheet
   says so. Session skips key on `CLAUDE_CODE_SESSION_ID`, which a Tervin child has only if Tervin's own
   environment carries it; how `skipped` behaves with an empty id was not read.
5. **`check`** prints a fourth prefix, `skipped:`. `Allowed by` treats it as `off` (no Confirm), quoting it.
6. **The Codex probe** now requires `--skip-git-repo-check` in `codex --help`; an older Codex is exit 4.
7. **`stack-doctor`** adds `--tokens`, a fifth line prefix `OVER BUDGET`, runs `node bin/stack-memory` and
   `node bin/stack-tokens` per config (reading instruction and memory files), and ends "doctor: something is
   missing or over budget (above)". Exit 1 now also means over budget.
8. **The graph's "current"** changed meaning (`lib/graph.mjs`): `graph.json`'s own `built_at_commit` (else
   `.stack-graph-head`) equals HEAD, `.graphify_root` names this checkout, no `.stack-graph-dirty` marker, and
   a clean tree; no graph is built under 300 tracked files (`STACK_GRAPH_MIN_FILES`). The new read-only
   `bin/stack-graph status [<folder>]` prints `graph:`, `built from:`, `checkout:`, `files:`, `rule:`,
   `warning:` and `use:` lines, fails open with exit 0, and exits 2 only on a usage error. The lock, log and
   failed-marker names in `bin/stack-session` are unchanged.
9. **New scripts** FR-005's search must name: `stack-eval` (spends money), `stack-goal-issues`,
   `stack-spec-issues`, `stack-spec-lint`, `stack-retro`, `stack-memory`, `stack-tokens`, `stack-graph`.
10. Unchanged: `partner/findings.schema.json`, `partner/result.schema.json`, `hooks/hooks.json` (empty diff),
    the pre-commit and pre-push line "stack: the secret scan stopped this <name> (see above)..."
    (`git-hooks/stack-hook:39`).

## Spec claims checked against the tree

Verified by symbol at `2336885`: no `publish_guard`, `stack.rs`, `partner.rs`, `stack-partner`,
`STACK_PARTNERS` or `updated_input` anywhere in `crates` or `ui/src`; `LaunchDraft` (`work.rs:3400`) with no
`purpose`; `HookRun { name, event, exit_code, outcome, stderr }` (`agent-runtime/src/runtime.rs:452`) pushed
at `claude/normalize.rs:667`, never stdout; `--include-hook-events` at `claude/mod.rs:432`; no
`--setting-sources` in `crates/agent-runtime/src`; `HOOK_TIMEOUT_SECS = 5` and `HOLD_BUDGET`
(`claude/hooks.rs:56`, `:76`); `the_real_cli_honours_a_refusal` (`hooks.rs:1186`); the `push` arm emitting
only `git.force_push` (`rules-engine/src/classify.rs:1637`); `gh` publishing only on `release` (`:1870`);
`Asker::Person` (`tervin-app/src/commands.rs:2498`) writing no row (`:2603-2612`) and
`a_command_a_person_pressed_a_control_for_writes_no_row_of_its_own` holding it (`:13124`);
`evaluate_action` at `:2567`; the arbiter's `ActionKind` mapping at `state.rs:2584-2587`; `run_briefly`
(`tervin-core/src/binaries.rs:509`) and `locate` (`:232`); `GitService::worktrees` and `remove_worktree`
(`git-service/src/lib.rs:529`, `:718`); `system_load.rs` counting descendants of this process.

### Already built

- Nothing of US1 to US8. What each story reuses exists: `evaluate_action` with `Asker::Person`,
  `HookRun`, `run_briefly`, `binaries::locate`, `GitService::worktrees`, the sealed Run and the
  `OUTBOUND` allowlist in `crates/tervin-app/tests/nothing_leaves_this_machine.rs`.

### Where the spec is wrong or stale

1. **The stack moved to 0.6.0 on 2026-11-15** (`origin/main` `690e1df`); the local checkout is still 0.5.0.
   The ten drift items above. US8's table lacks exits 8 and 9; US5's "the state directory is known before
   the run" is false at 0.6.0; `Allowed by` has four prefixes, not three; the doctor has five.
2. **US4's graph table is 0.5.0's meaning of current.** Re-deriving it in Rust would be a second definition
   that already disagrees (it ignores `built_at_commit`, `.graphify_root`, the dirty marker and a dirty
   tree). Default T045: draw `stack-graph status`'s lines verbatim, and for a 0.5.0 install say the line
   needs `stack-graph` from 0.6.0. FR-005 then names three scripts Tervin spawns, not two.
3. **Decision 1 is taken** (owner, 2026-11-14): inherit from the login shell, never set. Tervin today reads
   only `PATH` from the login shell (`binaries::prime_login_search_path`); reading one more variable is spec
   009 T009, which is under review and not built. Until then the child sees `STACK_PARTNERS` only when
   Tervin's own environment has it (T018).
4. **Under spec 048 the design slots moved**: Review is a list of change sets and the stacked page's tabs are
   removed (048 T073), so "between Overlap and Merge queue" has no place; the approval sheet is
   `ApprovalCard` (048 T048, phase 3); Runs and the Ledger are views in History (048 T080, phase 6); Settings
   is one page with no Context panel (048 T083), and spec 004 puts plugin rows in Agent tools (004 T025).
5. **Dependencies are less built than the spec assumes**: 018 and 043 have a spec only, so `purpose` and the
   findings reader do not exist; 013 has a plan with its publish path blocked on this spec (013 T034); 004's
   `host_plugins.rs` with `install_path` is planned (004 T022) and not built; 009 T009 is not built.
6. **Moved lines**, all re-found by symbol above. `ui/src/lib/strings.ts:381` (the `observed` row word) was
   not re-found and is not relied on.
7. **rtk is 1.2.0**, not 0.51.0. Whether its hook still answers `allow` with `updatedInput` is T003's
   measurement, not assumed.
8. **publish-guard is still unreadable**: no checkout, no plugin cache. Every US1 task that needs its
   behaviour is blocked on the tool; the classifier half is not.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| `approval-publish-guard` row | `ApprovalCard` (048 T048) | 3 |
| "branch cut by stack-partner", self-reported rows, observed paths | Board card (048 T060) | 4 |
| "Partner review", the partner sheet, the finished row's sentence | Review, the change set's detail header (048 T073), Dialog | 5 |
| A rewritten call's two commands; a partner Run's sub | History, Runs and Decisions (048 T080) | 6 |
| Stack health, the graph line, Partners | Settings, Agent tools (048 T089; 004 T025) | 6 |

## Open questions

Spec decisions, each with this plan's default:

- **Q1 (Decision 2)** Does a partner process seal a Run? Default: yes, one per process, `Actor::Human`. T039.
- **Q2 (Decision 3)** Is `*/stack-partner review|implement` run by an agent always an approval? Default:
  no rules-engine change; the row carries the edge case's sentence. T040.
- **Q3 (Decision 4)** Does US1 stay here? Default: yes, as 013 and 019 cite it. T041.
- **Q4 (Decision 5)** Scan at push only? Default: yes. T042.
- **Q5 (Decision 6, re-asked under 048)** Where "Partner review" and the sheet live. Default: an action in
  the change set's detail header, the sheet composed on 048's Dialog, both listed in 048's `seen.md`. T043.
- **Q6 (Decision 7)** The stack's graph build opt-in. Outside this repository; no Tervin work. T044.
- **Q7 (new)** The graph line: `stack-graph status` or Tervin reading the files. Default: `stack-graph`. T045.
- **Q8 (new)** Should Review's Verify and Dismiss call `stack-partner accept|reject`? Default: no; Tervin
  draws the `run:` line and the person runs the verb. T046.

Decision 1 is answered and is not asked again.

## Project Structure

### Documentation (this feature)

```text
specs/026-stack/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
├── seen.md          # T003's measurement and T049's real-window notes
└── tasks.md
```

### Source Code (repository root)

```text
crates/rules-engine/src/classify.rs                 # Publishing: git push, gh writes, GitHub MCP names
crates/agent-runtime/src/{runtime,claude/normalize}.rs   # HookRun.updated_input or the "as shown" sentence
crates/tervin-app/src/partner.rs                    # NEW: command line, check, launch, stop, exit sentence, last.json
crates/tervin-app/src/stack.rs                      # NEW: stack_status (stack-graph lines, rtk, graphify), stack_doctor
crates/tervin-app/src/publish_guard.rs              # NEW, blocked: ScanOutcome, the arbiter and evaluate_action step
crates/tervin-app/src/{lib,state}.rs                # IPC registration; arbiter step
crates/tervin-app/tests/{partner_run,partner_answer,stack_health,publish_guard_gate}.rs
crates/tervin-app/tests/nothing_leaves_this_machine.rs   # the stack-partner row
ui/src/surfaces/{review,board,history,settings}/, ui/src/design/tervin/ApprovalCard.tsx, ui/src/lib/api.ts
docs/ARCHITECTURE.md, SECURITY.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A sentence per exit code, including two the spec did not list | 0.6.0 added 8 and 9 | Drawing only the number would leave "nothing was sent" unsaid where it is observable |
| Nine of 49 tasks blocked on other specs or the tool | US1 needs publish-guard; US3 needs 018 and 043; the install path needs 004; the login-shell read needs 009 | Building those pieces here would be a second copy of each |
