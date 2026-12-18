# Premise check: specs 010–017 against the tree at 4a5c3a9 (2026-11-03)

Read-only. Every row is a grep, a `sed`, a `git` query, a CLI `--help`, or one web fetch; the
command is named in the evidence. Status vocabulary: TRUE / FALSE / STALE (true on 2026-09-19,
moved since) / UNVERIFIABLE. "To-build" means the spec is right that the thing is absent.
Design = `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` (`7525980`, 2026-09-20).
Parity = `docs/research/2026-09-19-design-parity.md`.

Shared facts used by several tables:

- **No Muse adapter exists.** `grep -rniw muse crates/agent-runtime/src crates/tervin-app/src crates/tervin-core/src` → 0; `crates/agent-runtime/src/` holds `acp/ claude/ codex/ local/`. Spec 003 (`specs/003-muse-runtime/spec.md`) owns it. `muse` is installed (`~/.local/bin/muse`; `muse --help` lists `serve` = "Serve an MSP session host over stdio", `schema`).
- **Registered IPC today** (`generate_handler!` in `crates/tervin-app/src/lib.rs`): includes `plan_gate_approve`, `role_list/role_save/role_delete`, `git_status/git_diff/git_log/git_branches/git_stage/git_unstage/git_apply_hunks/git_identity`, `run_list/run_trace/run_trace_markdown`, `thread_handoff`, `notification_settings/notification_settings_save`, `task_launch`, `launch_preview`. Absent: `fleet_*`, `insights_series`, `overlap_report`, `launchpad_list`, `knowledge_*`, `memory_*`, `scim_status`, `rbac_roles_save`, `task_dispatch_from`, `pr_*`.
- `ui/src/lib/ipc.registered.test.ts:136-152` UNWIRED = `alias_expand, block_set_tags, rules_add, rules_remove, threads_list`.
- `grep -rn effort crates/tervin-work/src` → 0 (launch effort unlanded, as critic-rules say).
- `.tervin/` is not tracked in this repo: `git ls-files | grep -c '^\.tervin/'` → 0.

---

## 010-fleet-graph

| # | Claim (spec line) | Status | Evidence |
|---|---|---|---|
| 1 | L8 dock is real and tested, `dock.dom.test.tsx`, thirteen claims | TRUE | `ui/src/surfaces/terminal/dock.dom.test.tsx`; `grep -cE '^\s*(it\|test)\(' ` → 13 |
| 2 | L8-9 derives from stored Thread events in the window | TRUE | `ui/src/surfaces/terminal/useFleet.ts:18` `useWorkspace`; header L13-14 "those events are real, they are on the Threads already, and the playhead re-renders the graph" |
| 3 | L9-10 `fleet_graph`, `fleet_events_since`, `fleet://node\|edge` zero hits | TRUE | `grep -rnE 'fleet_graph\|fleet_events_since\|fleet_status\|fleet://' crates ui tests` → 0 |
| 4 | L10-11 design Trace view derives nodes from Thread state, sizes clusters, derives flags, folds by Role | TRUE | design `V.graphViews = [{l:"Trace"…},{l:"Threads"…},{l:"Roles", tip:"One node per role, agents folded together"}]`; `V.alertSummary`, `V.problemLabel = … "Flagged only"` |
| 5 | L11 "(needs spec 005)" for roles | STALE | `role_list/role_save/role_delete` registered (`lib.rs`), `ui/src/surfaces/settings/roles.tsx` landed `bc99974` 2026-09-19; `useFleet.ts:227-230` already reads `thread.role?.name` per node. What is open is folding (`useFleet.ts:254` `clusters: []`) and `TODO.md:161` form defects, not "a way to create one" |
| 6 | L21 no edges → sentence, "existing claim kept" | TRUE | `dock.dom.test.tsx:54` `says_no_handoffs_recorded_rather_than_leaving_the_space_between_nodes_blank` |
| 7 | L22 "a Thread of each runtime (Claude, Codex, Muse, ACP)" | FALSE as a tree fact | No Muse adapter (shared facts); spec 003 not cited as a dependency |
| 8 | L26 scrubber, Live, Scrubbed as new | STALE/partial | Client-side scrubber with Live/Scrubbed already exists: `useFleet.ts:101-143` (`live`, `onScrub` → `setLive(false)`), `dock.dom.test.tsx:114` `moves_auto_follow_and_the_tracks_live_together…`. The IPC half (`fleet_events_since`) is absent (row 3) |
| 9 | L27 replayed bytes never reach a `BlockBuilder` | TRUE | `CLAUDE.md` load-bearing invariants; `.superpowers/sdd/2026-09-19-design-fidelity/spec-rewind.md` rule 1 |
| 10 | L30 Roles view folds by Role; "no role" bucket | PARTIAL / UNVERIFIABLE | Roles view toggle exists (`ui/src/design/glow/graph-layout.ts:34` `GraphView = "threads" \| "roles"`, `useFleet.ts:245-248`) but folds nothing (`useFleet.ts:254` `clusters: []`). "no role" is not in the design (`grep -c 'no role\|No role\|Unassigned' Tervin.dc.html` → 0): spec's own proposal |
| 11 | L33 SVG to 200, canvas above (spec §13) | TRUE | `docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:397` "Graph in SVG to 200 nodes, canvas above. \| Frame time at 200 and 500 nodes."; `ui/src/design/glow/Graph.tsx` draws `<svg` |
| 12 | L34 daemon-restart gap | TRUE foothold | `crates/tervin-app/src/commands.rs:757` `SUPERVISOR_LOST_EVENT = "pane://supervisor-lost"` |
| 13 | L35 "Orbit, Stint and Forge-style … (specs 018, 025)" | PARTIAL | 018 = Orbit, 025 = Stint (`head -1 specs/*/spec.md`); Forge is spec 023 and is not cited. "observed by <tool>" label: 0 hits in design |
| 14 | L39-40 ARCHITECTURE notes phase 3 emits no events | TRUE | `docs/ARCHITECTURE.md:2685` "## Phase 3 added no events, and the surfaces read on demand" |
| 15 | L39 `fleet_status` IPC here | TRUE absent; double-owned | Also spec 014 L23 claims `fleet_status` as a `tervin mcp` tool; v3 spec §8.5 L278 lists `fleet_*` (graph, events_since, status) |
| 16 | L41 Constitution VII (one shared list) | TRUE | `.specify/memory/constitution.md:76` |
| 17 | L43 FR-003 frame time into `docs/PERFORMANCE.md` | TRUE to-build | `grep -nE 'nodes\|frame time' docs/PERFORMANCE.md` → no graph row |
| 18 | L46 `useFleet.ts` replays client-side | TRUE | `useFleet.ts:28-40` TICKS, playback fraction |
| 19 | L4 parity finding 8 | TRUE | parity `:458` |

## 011-overview-insights

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L4 `UnbuiltSurface` holds Overview, Insights | TRUE | `ui/src/components/UnbuiltSurface.tsx:54-57` |
| 2 | L4 parity findings 5 and 7 | TRUE | parity `:395` (stat strip), `:432` (Insights) |
| 3 | L9-10 verdict outcomes exhaustive, sourced | TRUE | `crates/tervin-work/src/store.rs:2539` `pub fn verdicts`; three endings (`TODO.md:194`) |
| 4 | L10 all three `DeadlineKind` members | TRUE | `crates/tervin-work/src/model.rs:418-436` `NothingWaiting, AgentWaits, FailsOpen` |
| 5 | L13 empty → "No data yet" | TRUE (design) | design Tokens per day `emptyText: "No data yet. This series starts once a runtime reports tokens for a full day."` |
| 6 | L16 `CostSnapshot` figures are restated totals (so deltas needed) | TRUE | `crates/agent-runtime/src/claude/normalize.rs:1317` `self.cost.total_cost_usd = Some(cost)` from the `result` message; `crates/tervin-core/src/events.rs:218` |
| 7 | L20 Overview panels | TRUE | design `overview:` titles `Waiting on you \| Running now \| Recent verdicts \| Knowledge` |
| 8 | L20 role / test count the table does not hold | TRUE | `ui/src/surfaces/runs/RunTrace.tsx:26` "Role was not recorded on this Run"; `TestSummary` 0 hits in `crates/tervin-work/src`, `work.rs`, `ui/src/surfaces/review` |
| 9 | L21 Knowledge count, no total | TRUE | design "Files indexed 8,412 / Last indexed"; `ui/src/lib/api.ts:4054` `pathIndexStatus` |
| 10 | L24 "Average cycle time from `Store::transitions` (one query)" | PARTIAL | `store.rs:2106` `pub fn transitions(&self, task_id: &TaskId)` is per Task; a board-wide average is a new query. Chip absence today: `ui/src/surfaces/board/useBoard.ts:272-276` |
| 11 | L24-25 Cost this week "where reported" | TRUE | design chip `"Cost this week, where reported"`; product absence `useBoard.ts:266-270` |
| 12 | L29 Codex, LM Studio, ACP report no cost | TRUE | `codex/normalize.rs:188` `total_cost_usd: None`; `local/mod.rs:1204` "No total_cost_usd"; `acp/` 0 hits; design sub-line "Codex and LM Studio report none" |
| 13 | L32 `insights_series` absent | TRUE | 0 files |
| 14 | L34-35 `empty.dom.test.tsx`, `docs.claudemd.test.ts` | TRUE | `ui/src/components/empty.dom.test.tsx`, `ui/src/lib/docs.claudemd.test.ts` (under `lib/`) |
| 15 | L36 FR-003 `UnbuiltSurface.tsx:4,47` says "three" | STALE | Line 4 reads "two of them are built by later phases" (fixed in `bc99974`: `git log -S'two of them are built'`); only `:47` "The three, in `SURFACES` order." remains |
| 16 | L40 CLAUDE.md and README agree | TRUE | `CLAUDE.md:328-331` "Two are not built yet… Ten are built"; `README.md:71` |

## 012-coordinator

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L8 Forge `packages/multi-agent-coordinator`, deterministic, no model calls | TRUE | `~/Projects/forge/packages/multi-agent-coordinator/forge_coordinator/__init__.py:3` "A **deterministic** Supervisor (LangGraph StateGraph with zero LLM calls)" |
| 2 | L9-10 five patterns | TRUE | `forge/packages/contracts/forge_contracts/coordinator.py:56-63` `ORCHESTRATOR_WORKER, SEQUENTIAL_PIPELINE, FAN_OUT_FAN_IN, MAKER_CHECKER, DYNAMIC_HANDOFF` |
| 3 | L10-11 role tools = intersection, never widened | TRUE per research | `research/forge.md:24` (coordinator.py:69-79, selector.py); not re-read in Forge source |
| 4 | L11-12 worktree per worker; all-or-nothing merge, conflicts to a person | TRUE per research | `forge.md:24` (workspace.py, merger.py:1-7); not re-read |
| 5 | L12-13 red-team needs a second vendor | TRUE | `forge_coordinator/red_team.py:73-74` `HomogeneousAdversaryError` "The adversary shares the coder's provider" |
| 6 | L18-19 US1: `plan.proposed` → proposed Tasks on Specs; Approve files them; nothing launches before | FALSE as unbuilt — it is built | `tervin-core/src/events.rs:302` `plan.proposed`; `ui/src/surfaces/specs/useSpecs.ts:131` `proposedPlan(threadId, proposedAt, steps)`; `:406-425` `fileProposedTasks` → `api.planGateApprove`; `ui/src/lib/api.ts:4935`; `crates/tervin-app/src/work.rs:1133` `plan_gate_approve`; `lib.rs:1181`; test `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`; `TODO.md:190` done 2026-09-14. Filed as `ready_for_agent` or "in Backlog until this Spec is approved" (`useSpecs.ts:420-423`) |
| 7 | L21 "Muse echo provider" | FALSE | No Muse adapter; `grep -rniE echo crates/agent-runtime/src \| grep -i provider` → 0. "ACP fixture" exists: `crates/agent-runtime/tests/fixtures/`, `acp_session.rs` |
| 8 | L25-26 "Muse explores" | FALSE as tree fact | spec 003 not cited |
| 9 | L26-27 Context Bundle readable before it is sent | TRUE foothold | `thread_handoff` registered; `ui/src/components/ThreadPanel.tsx:2539` lands the briefing in the composer; `useFleet.ts:6-7` "whether the person sent it is not something Tervin observed"; `ContextInspector.tsx`, `ContextBundle` (`api.ts`) |
| 10 | L29 reviewer refused by its tool set | TRUE to-build | `model.rs` `pub struct Role` fields: `id, project_root, name, colour, glyph, default_mode, instructions, handoff_rules: Vec<String>, subagent_policy: String, created_at, updated_at` — no tool set |
| 11 | L32 issue dispatch "(spec 015)" | cross-ref drift | Issue → Task dispatch is spec 013 US4 (Launchpad "Dispatch creates a Task"); §8.5 names `task_dispatch_from`, not registered today |
| 12 | L32-33 "New task sheet" | UNVERIFIABLE name | `useBoard.ts:738` `api.taskCreate(…)`; `grep -rn 'New task' ui/src` → only a comment |
| 13 | L36 automation rules + loop guard | TRUE to-build | `grep -rniE automation crates/tervin-work/src ui/src/surfaces/board` → 0; design "Loop guard — At most 10 actions per rule per minute. A rule that trips the guard turns itself off and says so here." |
| 14 | L40 `PORT`/`TERVIN_PORT` from the allocator | FALSE as unbuilt — it is built | `crates/tervin-app/src/ports.rs` (`TASK_PORT_RANGE 49152..=65535`, `allocate_for_launch`); `crates/tervin-app/tests/task_launch.rs:166-167` asserts `("PORT", port)` and `("TERVIN_PORT", port)` in `config.env`; `agent-runtime/src/runtime.rs:244`. `TODO.md:331` is itself stale. Shared-resource warning: not built |
| 15 | L45-46 spec 002 FR-004; Task → blocked | TRUE | `specs/002-agent-routing/spec.md:91`; `crates/tervin-work/src/status.rs:31` `TaskStatus` has `Blocked` |
| 16 | L47 subagent policy | STALE-ish | `Role.subagent_policy: String` exists (`model.rs`); enforcement does not |
| 17 | L51 FR-001 `plan_gate_approve` IPC | FALSE | exists (row 6) |
| 18 | L54 merge into a scratch worktree | TRUE to-build | `crates/git-service/src/lib.rs:679` `merge_squash` "Squash `branch` into the current checkout… a conflict stays unresolved" |
| 19 | L55 Constitution III | TRUE | `constitution.md:41` |
| 20 | L4 v3 spec §7 | TRUE heading | v3 spec `:217` "## 7. The flows" |

## 013-review-in-full

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L4 §10, phase 7 "0 of 8 done" | TRUE (as phase-7 items) | v3 spec `:314` "## 10. Review"; `TODO.md:336-343` eight open items. Note the Changes tab *is* built (`ui/src/surfaces/review/useChanges.ts:16`), so "0 of 8 tabs" would be false |
| 2 | L4 design Review incl. Merge queue | TRUE | design `review:` titles `Verdict \| Changes, 4 files \| Overlap \| Merge queue \| Other tabs` |
| 3 | L8 git-service tests on a real temp repo | TRUE | `crates/git-service/src/lib.rs:2011+` `repo.read_git(["rev-list", …])` in tests |
| 4 | L11 `overlap_report` via `git status --porcelain=v2` | TRUE to-build; premise TRUE | `overlap_report` 0 hits; `lib.rs:263-268` `status()` passes `"--porcelain=v2"` |
| 5 | L12-13 Conflicts in a scratch worktree, written through `apply_patch` | PARTIAL | `lib.rs:811` `pub fn apply_patch` exists; scratch-worktree merge does not (row 012-18) |
| 6 | L18 `rev-list --parents --topo-order` DAG | TRUE to-build | rev-list appears only in tests (`lib.rs:2011,2069,2399,2418`) |
| 7 | L19 blame linked to `run_trace` | TRUE to-build / foothold | `run_trace`, `run_trace_markdown` registered; `blame` 0 hits |
| 8 | L22-23 `GIT_SEQUENCE_EDITOR`, stashes | TRUE to-build | 0 hits in `git-service` |
| 9 | L26-27 "Sends to github.com" | TRUE (design) | design "Pull requests, sends to github.com QuintinBotes/tervin"; GitHub App row "Sends to github.com." |
| 10 | L27 Launchpad; Dispatch creates a Task | TRUE (design) | design "Launchpad, dispatch an issue into a Task" |
| 11 | L30-31 merge queue re-runs gates (019, 020, 022) | TRUE titles; design gap unmentioned | `specs/019` Warden, `020` Review Voice, `022` Circuit Breaker. Design merge queue has "Merge next" and "The queue rebases each branch on the one before it and reruns its tests" but **no conflict state** (parity `:562-568`; `TODO.md:259`) — the spec's US5 does not say so |
| 12 | L34-35 TestSummary joined to Task; "parity Review conflict" | TRUE | `TestSummary` in `crates/block-engine/src/model.rs` and `api.ts` only; parity `:515` |
| 13 | L36 `disabledReason`, required note | TRUE | `useChanges.ts` 2 hits; parity `:515` |
| 14 | L39 `git_*`, `pr_*`, `launchpad_list`, `overlap_report` per §8.5 | TRUE reference; naming gap | v3 spec `:282-285` names `git_*` (graph, conflicts, resolve_hunk, rebase_plan, rebase_run, blame_with_agent, stash_list, stash_apply, stash_drop); the eight `git_*` commands already registered (status, diff, log, branches, stage, unstage, apply_hunks, identity) are not in that list and the spec does not reconcile the two |
| 15 | L41 `tervin-connect` | TRUE absent | `ls crates/tervin-connect` → no such directory |
| 16 | L45 each tab states its absence | already TRUE | `useChanges.ts:323` "The ${tab} tab is not built in this tree yet"; tabs `:16-23` |

## 014-knowledge-memory

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L4 v3 §9, phase 8; Forge knowledge-core; Utopia spec 024 | TRUE | v3 spec `:290`, `:302-303`; `forge.md:27`; `specs/024-utopia` |
| 2 | L8 `file-index` gains chunking, FTS5, sqlite-vec | TRUE to-build | `crates/file-index/src/` = `fuzzy.rs, lib.rs`; `grep -ciE 'fts\|chunk\|embed'` → 0; no `sqlite-vec` in any `Cargo.toml`; `rusqlite 0.40.1 features=["bundled"]` in `block-engine` and `tervin-work` (FTS5 in that bundled build: UNVERIFIABLE without a build) |
| 3 | L8-9 local adapter's `/v1/embeddings` | adapter TRUE, route absent | `crates/agent-runtime/src/local/mod.rs:3-4` (`/v1/models`, `/v1/chat/completions`); `v1/embeddings` 0 hits |
| 4 | L9 RRF k=60; `fusion.py` is 56 lines | TRUE | `wc -l ~/Projects/forge/packages/knowledge-core/forge_knowledge/fusion.py` → 56; `forge.md:27` |
| 5 | L10-12 what Forge does (sync, auto-inject, hosted embedders, MCP polling) | TRUE per research | `forge.md:27,67` (`default_workflow.py:70`, `context.py`, `beat.py:110`); not re-read in Forge source |
| 6 | L17-18 Overview Knowledge count | TRUE (design) | design Knowledge rows "Files indexed", "Last indexed" |
| 7 | L23 tools on `tervin mcp` (stdio) | TRUE server; names drift; double-owned | `crates/tervin-app/src/cli.rs:70` `WORD_MCP`; `crates/tervin-app/src/mcp_server.rs` serves `tervin_recent_runs`, `tervin_verify_ledger` (`:99,:125,:558`) — prefix `tervin_`, which the spec's names lack; `fleet_status` also claimed by spec 010 FR-001 |
| 8 | L24 Ledger attribution as external actor | TRUE | `mcp_server.rs` header: "attributed, in the Ledger, as `Actor::External`" |
| 9 | L28 `.tervin/memory/<project>.md` from `memory_notes` | TRUE to-build | `docs/ARCHITECTURE.md:357` documents the path "not a claim that this file exists"; `memory_notes` listed as unbuilt in `tervin-work/src/store.rs:17`, `model.rs:10`; `TODO.md:187`; `.tervin/` not tracked here |
| 10 | L31 Constitution III | TRUE | `constitution.md:41` |
| 11 | L33-34 `memory_append` is the first write verb; needs the EXTENSIBILITY argument | TRUE | `mcp_server.rs:28-30` "Read-only, and that is the design rather than the first slice… There are no actions in this first surface" |
| 12 | L38 "Query time at 50k chunks; chunks per second (spec §13)" | PARTIAL | v3 spec `:393` "sqlite-vec statically linked \| Query time at 50k chunks"; "chunks per second" 0 hits in §13 |
| 13 | L42 agent on each host "(Claude, Codex, Muse)" | FALSE as tree fact | No Muse adapter; spec 003 |

## 015-connect-identity

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L4 parity finding 6 | TRUE | parity `:412`, `:427` |
| 2 | L9 `crates/tervin-connect` | TRUE absent | `ls` → no such directory; `TODO.md:350` |
| 3 | L10-11 design draws "Connected" from configuration | TRUE | design Integrations `main: "GitHub App", sub: "Installed on QuintinBotes/tervin. Sends to github.com.", pill: "Connected"` |
| 4 | L12 `TERVIN_LIVE_GITHUB=1` | TRUE pattern | 0 hits for GITHUB; `TERVIN_LIVE_CLAUDE` in 3 files |
| 5 | L16-17 events-by-channel matrix; the bell | TRUE | design Notifications rows "Approval requested \| Desktop on Email off Slack: no webhook set"; product `SettingsSurface.tsx:184` "The events-by-channel matrix is not built in this tree yet"; `ui/src/shell/Bell.tsx:46` |
| 6 | L20 seven tracker syncs | TRUE | design "Board sync — Jira, Linear, Asana, Monday, ClickUp, Trello, GitLab. None connected." |
| 7 | L23-24 Team says "not built in this tree yet" | TRUE | `ui/src/surfaces/settings/useSettings.ts:51,99`; design Team `emptyText: "No identity provider connected, nothing observed. SSO, SCIM and the role table stay unconfigured until a sign-in has happened."` |
| 8 | L27 `prices.toml` | TRUE absent | `find . -name prices.toml` → none; `TODO.md:351`. No story in this spec reads prices (cost lives in 011) |
| 9 | L31 FR-001 names | TRUE per §8.5; partly existing | v3 spec `:280-283`; `notification_settings`, `notification_settings_save` already registered — the spec treats `notification_*` as new |
| 10 | L32 `capability_surface.rs` | TRUE | `crates/tervin-app/tests/capability_surface.rs` |

## 016-design-parity

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L4-5 zip byte-identical to repo copy (`cmp`) | TRUE for the four repo files; zip has more | `unzip -p "$HOME/Downloads/App redesign specs.zip" X \| cmp -s - docs/…/X` → same for `Components.dc.html`, `Tervin.dc.html`, `support.js`, `assets/tervin-logo.png`. Zip (2026-11-03 19:50) also holds `Tervin-print.dc.html`, `_ds/nocturne-…/styles.css`, `context/spec-notes.md`, `github.md`, `doc-page.js` with no repo copy |
| 2 | L6-7 parity §3-§5 | TRUE | parity `:336`, `:491`, `:541` |
| 3 | Item 1 History commit row silent | TRUE | design `history:` row tags `Block \| Block \| Prompt \| Commit`; `grep -ni commit ui/src/surfaces/history/*` → 0 |
| 4 | Item 2 segmented switch | TRUE | `ui/src/surfaces/history/HistorySurface.tsx:25` `<Segmented …>` |
| 5 | Item 3 `SealedRun.hash` | TRUE | `ui/src/lib/api.ts:1564` fields incl. `prev_hash`, `hash`; `LedgerSurface.tsx` 0 `hash` hits |
| 6 | Item 4 intact/broken/unsealable | TRUE | `ui/src/surfaces/ledger/useLedger.ts:262-270` |
| 7 | Item 5 Debug health; "no frame counter or orphan count claimed" | design TRUE; product absent | design `debug:` "Diagnostics" rows `Daemon Connected \| Renderer "WebGL, 60fps, 0 dropped" \| PTY host "3 panes, 0 orphaned" \| docker Found`; `ui/src/surfaces/debug/*` 0 daemon/renderer/fps hits. Dropping the two figures is what goal §5 forbids (propose a measurement) — a critic matter |
| 8 | Item 6 Spend | TRUE | design "Spend and tool limits" + $40 sub-line; `useSettings.ts` 0 `spend` |
| 9 | Item 7 Unattended runs | TRUE | design "Unattended runs" panel; product none |
| 10 | Item 8 Context | TRUE | design "Context" (AGENTS.md, .tervin/skills/…); `ui/src/components/ContextInspector.tsx`; `ContextBundle` in `api.ts` |
| 11 | Item 9 Team | TRUE | row 015-7 |
| 12 | Item 10 empty sentences | UNVERIFIED | parity `:534` only; not re-checked per panel |
| 13 | Item 11 gutter "owner ratifies right or overturns to left"; FR-003 "waits for the ruling" | STALE | `TODO.md:153` done 2026-09-19 `bc99974`: "the owner read the cost and chose the design's side" (left); cost measured 13 of 86 columns |
| 14 | Item 12 cites `TODO.md:257` | FALSE citation | `:257` is "What writes a checkpoint is unbuilt"; the form-C deletion is `TODO.md:265`. Files exist: `ui/src/terminal/wellc.ts`, `WellColumn.tsx`, `wellc-probe.ts` |
| 15 | Item 13 traceability; spec 023 | TRUE ref; product UNVERIFIED | `specs/023-forge/spec.md:16,28` owns R→A→T; `grep -rni traceab ui/src/surfaces/specs` → 0 |
| 16 | Item 14 Runs rows role | TRUE | `RunTrace.tsx:26`; design Runs rows `run_T1 Coder` |
| 17 | Item 15 inbox deadline kinds; no Approve/Refuse on fails-open | kinds TRUE; second half UNVERIFIED | `AgentsSurface.tsx:119-127`; `api.ts:4608` `deadline_kind: "nothing_waiting" \| "agent_waits" \| "fails_open"`; 0 `fails_open` hits in `agents/*.ts` non-test |
| 18 | Item 16 `UnbuiltSurface.tsx` "three" | STALE | row 011-15: only `:47` |
| 19 | Item 17 `activeIso` literal; duplicate `@claude-code` | TRUE, with a reading note | `Tervin.dc.html:735` `V.activeIso = activeThread ? activeThread.iso : "Worktree"` (parity cited `:638`; moved with `7525980`). The duplicate is **computed**: `V.mentionList = s.threads.filter(running\|waiting).map(t => ({ handle: "@" + t.name.toLowerCase().replace(/\s+/g,"-") …}))` over `t1` and `t4` both named "Claude Code"; `grep -c '@claude-code'` → 0 in both the current and the `6cedebf` copy |
| 20 | FR-001 design fixes written up for the owner | consistent | `7525980` "The design file is the one the owner is editing" |

## 017-checkpoints

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | L4 parity finding 4 | TRUE | parity `:377` |
| 2 | L8-9 the two quotes | TRUE | design `Rewind here` `title="Set every later Block aside and put the composer back here. The worktree is not touched."`; Checkpoints row `cp_4f2c1a0 … "74 passed. Worktree clean at this point."` |
| 3 | L9 "Both cannot be true" (and the blocked status) | STALE | `TODO.md:259` re-read 2026-09-26: "Both are true if a checkpoint is a record and a rewind is a view, so the real question is… what writes a checkpoint"; `TODO.md:256` "What rewind does in the design is a **view** operation" |
| 4 | L6-11 blocked; nothing specified | STALE | Display half specified: `.superpowers/sdd/2026-09-19-design-fidelity/spec-rewind.md` (rebuild scrollback from recorded Block bytes; four rules), `plan-rewind.md`, `review-rewind.md` — none cited |
| 5 | L10 nothing records a checkpoint | TRUE | `TODO.md:257` "nothing in this tree does it"; `git-service/src/` = `diff.rs identity.rs lib.rs model.rs`, no ref/stash writer (crates not grepped for the word `checkpoint`) |
| 6 | L10-11 foothold `ReplayBoundary`, `ptyAttach` | TRUE | `crates/tervin-app/src/commands.rs:609` `pub struct ReplayBoundary`; `ptyAttach` in 6 files |
| 7 | L15 Claude Code `/rewind` "does not cover what a bash command touched" | PARTIALLY TRUE (overstated) | `WebFetch https://code.claude.com/docs/en/checkpointing` "Bash command changes not tracked": "A file that only Bash commands changed isn't tracked and stays as it is" **but** "Once Claude has edited a file with its file editing tools in your conversation, `/rewind` undoes changes that Bash commands make to that file afterward." Checkpoints are per prompt that starts a turn; subagent and external edits not restored |
| 8 | L22 "Per Block, per turn, or user-marked?" | STALE as open | Design answers per Block: live row "No checkpoint until this Block finishes."; `TODO.md:256` "Checkpoint N, written when this Block finished" |
| 9 | L21 files/conversation/both | partly answered | Design's rewind is a view (row 3); what is open is what writes a checkpoint (`TODO.md:257`, `:259`) |
| 10 | L23-24 Muse `session/fork` | UNVERIFIABLE | `muse schema` only writes (`generate-json-schema --out DIR`), which this task forbids; no Muse adapter in tree |
| 11 | L27 FR-001 private ref per Thread worktree | TRUE to-build | cost and untracked files unanswered by the design (`TODO.md:257`) |

---

## Open `docs/superpowers/TODO.md` items a spec in 010–017 should own but does not

| TODO line | Item | Should be owned by | Status in the spec |
|---|---|---|---|
| 157 | Graph zoom-to-fit has no ceiling; one node fills the dock | 010 | not mentioned |
| 158 | Six timeline ticks all read "0s" on a sub-second run | 010 | not mentioned |
| 258 | Re-read R8 against the three-view dock: Trace view derived from Thread state, `Flagged only` filter, collapsing alert row, legend, "live, Xm Ys so far" readout | 010 | only Threads/Roles and a scrubber are specified; Trace, Flagged only, alert row, legend, readout absent |
| 259 | Merge queue has no conflict state — a design gap | 013 US5 | not mentioned |
| 260 | Nothing in the consistency web reads the design asset | 016 | not mentioned |
| 196 | Re-compose `ui/src/surfaces/specs/Surface.tsx` out of Glow and delete it | 016 | not mentioned |
| 162 | Agents offers a live Interrupt on a completed Thread | 016 (Agents row) | not mentioned |
| 155, 159, 160 | Threads column / status strip never photographed; wrapped command line drawn as output; status strip ellipses fields | 016 (Terminal) | not mentioned |
| 187 | Six phase-8 tables: `knowledge_chunks`, `knowledge_vectors`, `memory_notes` / `notifications`, `identity`, `integrations`; `tervin-work` is at schema 5 | 014 / 015 | neither names the tables or the schema bump |
| 385 | `docs/PERFORMANCE.md` gains a row for every measurement the spec names | 010 FR-003, 014 FR-002 cover two | the rest unowned in range |
| 256-257 | Checkpoints: display half specified in `spec-rewind.md`; what writes one is open | 017 | spec cites neither |
| 190, 331 | `plan_gate_approve` (done) and port allocation (built, TODO entry stale) | 012 | repeated as new work |
