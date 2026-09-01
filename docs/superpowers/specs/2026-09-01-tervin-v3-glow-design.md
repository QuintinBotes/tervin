# Tervin v3: the engineering specification

Written 2026-09-01 against the tree at `77ef1fe` on branch `remove-linux`, plus the
uncommitted explorer-search work that branch carries. Every claim about the tree was
checked against a file, not a filename. Every decision here was put to the owner one at a
time and answered; the decision log is section 2 and nothing in later sections
contradicts it. Where this document and the Claude Design output disagree, this document
wins on facts and the mockups win on pixels.

**Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `docs/DESIGN.md` before this.** This
document assumes them and changes several of their rules on purpose; each change is
named where it happens.

## 0. The governing rule, and the live list

**Everything the v3 specification describes is built, and everything in the morning
brief is built too.** The owner said this in plain words after earlier answers trimmed
scope. Where a number in the specification has no honest source, the same feature is
built in the most honest form it can take. No feature is dropped, deferred without a
phase, or replaced with a disabled control.

**A live TODO list is kept at `docs/superpowers/TODO.md` and it is never allowed to go
stale.** It lists every item in every phase with a state, and it is updated in the same
commit as the work it describes. A session that ends without updating it has not
finished. There are no exceptions to this and no excuses for it; the owner asked for
exactly this sentence.

## 1. Sources, in precedence order

1. **The decision log**, section 2 of this document.
2. **The v3 specification**, `2026-09-01-tervin-v3-source-spec.md` beside this file.
3. **The morning brief**, `2026-09-01-tervin-ade-morning-brief.md` beside this file,
   for the Review set, the dispatch sources, port isolation, shared-resource warnings,
   cross-session memory and cross-agent context.
4. **The mockups**, `assets/v3-mockups/`, references A to F. The two Paper Chrome images
   in that folder are not references and are named so.
5. **The Claude Design prompt**, `2026-09-01-tervin-v3-claude-design-prompt.md`, which
   carries the pixel-level spec and is what the owner pastes into Claude Design. Its
   output, when it arrives, is the pixel authority.
6. **Forge**, github.com/QuintinBotes/forge, for the model being ported. The parts that
   port are named in section 4; nothing else from it is in scope.

## 2. The decision log

Twenty-two decisions, each taken by the owner. The number is the one used everywhere
else in this document and in `docs/superpowers/TODO.md`.

| # | Decision |
|---|---|
| 1 | **Three chromes, Glow by default.** Paper and Graphite stay selectable. Glow's blur, gradient and glow tokens are a superset of `ChromeTokens`; the flat chromes set them to none. Gradient and glow encode state and focus only. |
| 2 | **Forge's six subsystems port into Rust and SQLite.** Forge's Python stack runs nowhere. Spec engine, coordinator, sandboxed runtime, hybrid knowledge, board, approvals. |
| 3 | **Accounts are an optional layer.** Team (OIDC and SAML sign-in, SCIM, RBAC) is built and declared Partial until a sign-in is observed. Integrations, notifications and BYOK are built. The app runs without signing in. The repository is private. |
| 4 | **One `SURFACES` list, two renderings.** Tab row: Terminal, Board, Agents, Specs, Settings. Rail: Overview, Terminal, Board, Agents, Specs, Runs, Insights, Review, Ledger, History, Debug, Settings. Board is home. |
| 5 | **Spec is the parent, Task is the card.** Spec keeps `repos`, `execution_mode`, `skill_profile`. Plan folds into the Spec's task generation. |
| 6 | **Spec text in the repo**, `.tervin/specs/<slug>.md` with a frontmatter id; state in SQLite keyed by that id. |
| 7 | **Three board columns**, Backlog, In progress, Review & approval. Done cards leave on merge. Drag consults the transition table. |
| 8 | **The card's progress bar is drawn as specified** and its percentage is criteria met over criteria written. No criteria, no bar. |
| 9 | **Three isolation tiers, all built.** Worktree; Container needs docker on PATH; gVisor needs docker to report the `runsc` runtime. |
| 10 | **Model select is cross-provider and every row names its runtime.** A model whose runtime is absent is greyed with the reason. Local models come from the existing local adapter. |
| 11 | **Cost is an estimate with its basis shown**: price per token times median tokens of past runs in the role. |
| 12 | **Roles carry handoff rules and a subagent policy**; the coordinator dispatches under gates. |
| 13 | **Graph has Threads and Roles views**; edges are observed handoffs or Spec to Task dispatch only. Timeline replays the stored event stream. |
| 14 | **Composer keeps the shipped form**: the Agent or Terminal pressed pair, `@name` addresses a Thread, Send becomes Stop. |
| 15 | **Motion test rewritten**: ceiling 400ms, transform-only movement, loops 1s to 2s only under a live-state selector, a reduced-motion rule per loop. |
| 16 | **Review in full, in this change**: commit graph, merge editor, rebase, blame naming the agent, stashes, GitHub PRs. |
| 17 | **Launchpad and conflict prevention in.** |
| 18 | The governing rule of section 0. |
| 19 | **Delete all nine** from the morning list. Section 12. |
| 20 | **Container mounts**: the worktree read-write at the same path, the profile's runtime config directory read-write, git identity as environment, network on, nothing else. |
| 21 | **Status bar CPU and RAM**: machine totals on the bar, the agents' process-tree share on hover. |
| 22 | **Phase order**: section 14. |

Two later instructions from the owner are decisions too: the terminal well may change
renderer if that is what reaching the mockup look takes (section 9), and the tech stack
may change anywhere a change is faster and measurably better (section 13).

### 2.1 Decisions 23 to 36, taken so that implementation asks nothing

| # | Decision |
|---|---|
| 23 | **Branching.** The explorer-search work was committed on its own (`0921e82`). Each phase is a branch off `main`, `v3-phase-<n>`, merged to `main` when the phase is green. |
| 24 | **Spec lifecycle has five states**: draft, clarifying, approved, executing, done. Done means every Task under it is done or cancelled and, where criteria exist, every criterion is met. Forge's implementing is executing; validated and closed collapse into done. |
| 25 | **Approval promotes.** A Task under an unapproved Spec is `backlog`; approval moves every Task under it to `ready_for_agent`; a Task with no Spec starts at `ready_for_agent`; `ready` is reached only by hand and shows as "Held". Each move is a `task_transitions` row with the approval as actor. |
| 26 | **Worktrees branch from the project's base branch at its current tip**, after a fetch when a remote exists. The modal shows "from main at <sha>". The branch name is editable. |
| 27 | **Approve and merge squashes by default, per project**: one commit titled with the Task, carrying the Spec id, a trace link and the agent as co-author. Project setting offers squash, merge commit, or rebase. |
| 28 | **Send back reopens** (`in_progress`, note sent as the next prompt when the Thread is alive; otherwise `ready_for_agent` with the note attached). **Reject cancels** and keeps the worktree until archived. **Approve and merge deletes** the worktree and branch after the merge lands. Every verdict is a Ledger row. |
| 29 | **Secrets are environment variable names only.** Every secret field takes a name; Tervin resolves it through the login shell at the moment of use; Test connection reads it live; absent says "not set in your environment". Tervin writes no secret to disk. No Keychain; see the signing constraint in SECURITY.md. |
| 30 | **The container image comes from `.tervin/Dockerfile`**, read under the no-write guard, built by a "Build image" button that fills a pane with the `docker build` line and never runs it. The image name becomes the default once a build has been observed to succeed. One example Dockerfile ships in `docs/`, never written into a project. |
| 31 | **GitHub: token first, App as well.** Two rows in Integrations; whichever is configured and observed working is used, and the PR tab says which. |
| 32 | **Trackers: pull to Backlog on demand, push status always for linked Tasks.** Issues appear in Launchpad; Dispatch links a Task; every status change and verdict is pushed as a comment and a transition where the tracker allows; the card shows the tracker key. Nothing pulls or pushes without a link. |
| 33 | **The daemon's HTTP listener binds loopback only**, port shown in Settings. Sign-in callbacks work; SCIM from a hosted provider cannot reach it and the Team screen says so beside the endpoint. Partial until a provisioning call is observed. |
| 34 | **Prices live in `prices.toml`** with an as-of date; the estimate's hover names the date; a test fails when the file is older than ninety days; local models are priced zero with the basis "local, no metered cost". |
| 35 | **Four dependencies, pinned**: `lucide-react` for icons, `dagre` for the graph layout, `sqlite-vec` statically linked through its Rust crate. Charts, drag and drop and the timeline are hand-rolled SVG on `drag.ts`. |
| 36 | **3.0.0 when phase 8 lands.** Until then the six status notices say "3.0.0 in progress, builds as 2.2.0". |

### 2.2 Defaults the owner accepted without a question

1. Task key `<PREFIX>-<n>`; prefix per project, default the first four letters of the repository name in capitals; `n` per project.
2. Port range 4000 to 4999, configurable; the allocator confirms the port is free at launch.
3. Deleting a Task with a live Thread is refused: "Stop the agent first".
4. Email is SMTP: host, port, user in Settings; password as an environment variable name.
5. Slack is an incoming webhook, one way.
6. Desktop notifications use the existing notification path.
7. The embedding model is chosen in Settings from the endpoint's list; none chosen means full-text only, and the Knowledge panel says so.
8. The index walks gitignore-aware through `file-index`, text files up to 1MB, skipping SECURITY.md's credential-file list.
9. Insights retention is the history retention window.
10. Single-agent mode has no plan gate; the plan shows in the Task's Plan tab.
11. With one identity the signed-in identity is admin; the other roles are enforced only on sign-in identities.
12. The launch prompt names: the task title and key, the spec path, the role path, the criteria, the notes file path, the branch, the port. Nothing else, ever.
13. Docker present and no image set: the segment says "No image set in Settings".
14. CI stays: `ci.yml` and Dependabot.
15. Spec slug is the kebab of the title, unique by numeric suffix.
16. A note is required for Send back and Reject, optional for Approve.
17. Board automation rules are authored in Settings, each shown as a sentence, loop guard ten actions per rule per minute.
18. Task kind and priority keep Forge's sets, each a pill.
19. Graph clusters per Spec are dagre compound nodes.

## 3. Product boundary

A personal agentic development environment for one developer running several coding
agents on one machine, macOS only, with an optional accounts layer. The unit of work is
a delegated Task under a Spec. The developer writes the spec, dispatches, watches, and
gives a verdict. The honesty rule is unchanged and every element below names where it
applies:

> **Tervin never claims a capability it does not have.**

## 4. What ports from Forge, and where it lands

Forge is Python 3.14, FastAPI, Postgres. None of it runs. What is translated:

| Forge | Tervin home | What comes over |
|---|---|---|
| `forge_contracts.enums.TaskStatus` and `forge_board/workflow.py` | `crates/work-engine/src/task.rs` | The eight statuses and `TASK_STATUS_TRANSITIONS`, the legal-transition table, verbatim. `can_transition` is the only way a status changes. |
| `forge_contracts.enums.SpecStatus`, `dtos.SpecManifest`, `OpenQuestion`, `ADR`, `RequirementTrace`, `CheckResult`, `ValidationReport` | `crates/work-engine/src/spec.rs` and `crates/block-engine/src/spec_file.rs` | The lifecycle, folded to five states per decision 24; the manifest fields; traceability rows; validation checks. |
| `forge_contracts.enums.ApprovalGate` (spec, plan, pr) and `forge_approval` | `crates/work-engine/src/gates.rs` on top of `rules-engine` | Gate types as Tervin Rules approval kinds. Deploy and incident gates do not exist here because nothing deploys. |
| `forge_contracts.enums.ExecutionMode`, `SubAgentPolicy`, `HandoffRules`, `forge_coordinator` | `crates/work-engine/src/coordinator.rs` | Single-agent and supervised multi-agent modes, the plan gate, dispatch by role under policy. |
| `forge_board/automation/*` | `crates/work-engine/src/automation.rs` on top of `block-engine`'s triggers | Rules with conditions, actions, a loop guard and a snapshot. |
| `forge_knowledge` (pgvector plus full-text, RRF k=60) | `crates/knowledge/` | Chunking, embeddings through the local model adapter, full-text through the existing FTS5, fusion by reciprocal rank at k=60. |
| `forge_agent` sandbox classes | `crates/agent-runtime/src/isolation.rs` | The tier names and their guarantees as documented text; the mechanism is docker, section 8. |
| `apps/web/src/lib/board/status.ts` | `ui/src/lib/board.ts` | Column order, labels, `forwardTarget`, `backwardTarget`, `legalTargets`, mirrored from the Rust table and asserted equal by a test that reads both. |

Not ported: LangGraph, Celery, Temporal, Redis, MinIO, sprints, milestones, epics,
velocity, capacity, incidents, postmortems, marketplace, benchmarks, deployment gates,
SSO server-side session stores. None appears in the v3 specification.

## 5. The object model

### 5.1 Rust types, in `tervin-core` where they are vocabulary

```rust
// crates/tervin-core/src/work.rs  (new; tervin-core still depends on nothing)
pub struct SpecId(String);          // the frontmatter id, ULID
pub struct TaskId(String);
pub struct RoleId(String);

pub enum SpecStatus { Draft, Clarifying, Approved, Executing, Done }   // decision 24
pub enum TaskStatus { Backlog, Ready, ReadyForAgent, InProgress, InReview, Blocked, Done, Cancelled }
pub enum ExecutionMode { SingleAgent, SupervisedMultiAgent }
pub enum Isolation { Worktree, Container, Gvisor }
pub enum GateKind { Spec, Plan, Pr }
pub enum Verdict { Approved, SentBack { note: String }, Rejected { note: String } }

pub struct Role {
    pub id: RoleId,
    pub name: String,
    pub colour: String,                       // hex, from the five in the design
    pub default_mode: String,                 // "plan" | "ask" | "auto"
    pub instructions: Option<String>,         // ".tervin/roles/<role>.md", told to the agent, never injected
    pub handoff_rules: HandoffRules,
    pub subagent_policy: SubAgentPolicy,
}
```

`Thread` (existing, `tervin-core/src/thread.rs`) gains `task_id: Option<TaskId>`,
`role: Option<RoleId>` and `isolation: Isolation`. Nothing else on it changes.

### 5.2 The Spec file

`.tervin/specs/<slug>.md`, parsed by `block-engine/src/spec_file.rs`, which sits under
`no_route_here_writes_or_runs_anything` like `workflow.rs` and `notebook.rs`. Written only
by `spec_save`, an IPC command in `tervin-app`, on the user's explicit Save, the way
`plan_save` writes today.

```markdown
---
id: 01J9…                # ULID, assigned on create, never edited
title: Implement auth service
repos: [tervin]          # names Tervin resolves to known project roots
execution_mode: supervised_multi_agent
skill_profile: backend
---
## Requirements
- R1 …
## Acceptance criteria
- [ ] AC1 … (test: crates/auth/tests/login.rs::a_bad_password_is_refused)
- [x] AC2 …
## Open questions
- Q1 … 
  resolution: …
## Constraints
- …
## Decisions
- ADR-1 …
```

Status, task links, transitions and timestamps are not in the file; they are runtime
state and live in SQLite keyed by `id`. The parser records every line it could not
classify under a `raw` field and the Specs surface shows it, which is the
`runtime.unclassified` rule applied to a document.

### 5.3 SQLite

Tables added to `block-engine/src/store.rs`, in the same migration style as `runs`:

| Table | Columns, in brief | Why |
|---|---|---|
| `specs` | id, project_root, path, status, approved_at, content_hash, updated_at | State for a file the repo owns. `content_hash` is what the Ledger records at launch. |
| `spec_questions` | spec_id, qid, text, resolution, resolved_at | Resolution history survives a file edit. |
| `tasks` | id, spec_id NULL, title, description, kind, status, priority, role_id, thread_id NULL, worktree, branch, port, depends_on JSON, created_at, updated_at, archived_at | The card. |
| `task_transitions` | task_id, seq, from_status, to_status, by (user or automation rule id), at | Every column move, for the trace and for Insights' cycle time. |
| `task_criteria` | task_id, cid, text, test_ref NULL, met_by (user or test), met_at NULL | The only denominator a bar may have. |
| `roles` | id, name, colour, default_mode, instructions_path, handoff_rules JSON, subagent_policy JSON | Four seeded rows, user-editable. |
| `verdicts` | task_id, verdict, note, at, merged_commit NULL | The exit from Review. |
| `gate_requests` | id, kind, subject_id, status, requested_at, answered_at, deadline_kind | Joined with Tervin Rules' approval rows; `deadline_kind` is the unequal-deadlines fact. |
| `notifications` | id, kind, subject, text, read_at, channel_sent JSON | The bell's list and what each channel was sent. |
| `knowledge_chunks` | id, project_root, path, kind, start_line, end_line, text, content_hash | FTS5 external-content table over `text`. |
| `knowledge_vectors` | chunk_id, model, dim, vector BLOB | Through `sqlite-vec`, section 13. |
| `memory_notes` | id, project_root, task_id NULL, thread_id, text, at | Cross-session memory, written by agents through an MCP tool. |
| `identity` | provider, subject, display, token_ref, observed_at | Team. `observed_at` NULL means Partial. |
| `integrations` | kind, config JSON, state, last_ok_at, last_error | GitHub App, Slack, the seven trackers. |

`runs` (the Ledger) gains two nullable columns, `task_id` and `spec_hash`, and the hash
chain covers them. Nothing in an existing row changes.

### 5.4 The transition table

Forge's table verbatim, and the three places it must agree are bound by tests:
`work-engine` owns it, `ui/src/lib/board.ts` mirrors it, and
`board.transitions.test.ts` reads both and fails on any difference. The board's
columns map statuses: Backlog holds `backlog`, `ready`, `ready_for_agent`; In progress
holds `in_progress` and `blocked`; Review & approval holds `in_review`; `done` and
`cancelled` are not columns. A drag's drop target is `legalTargets(src)` intersected with
the column's statuses, and the Rust side re-validates on write.

## 6. IPC and events

Every command below goes into `generate_handler!` and every one has an `invoke()`
caller in `ui/src/lib/api.ts`, because `ipc.registered.test.ts` requires it. Names follow
the existing `noun_verb` form.

**Specs:** `spec_list`, `spec_read`, `spec_save`, `spec_approve`, `spec_resolve_question`,
`spec_validate` (runs the traceability and check report).
**Tasks:** `task_list`, `task_create`, `task_update`, `task_move` (validated transition),
`task_archive`, `task_delete`, `task_criteria_set`, `task_dispatch_from` (source: test,
trigger, selection, issue).
**Launch:** `task_launch` (model, profile, role, isolation, require_verdict), which
creates the worktree, allocates a port, writes the Ledger entry with mounts, and starts
the Thread; `launch_preview` (mounts, branch, docker and runsc findings, cost basis).
**Verdicts and gates:** `task_verdict`, `gate_list`, `gate_answer`, `plan_gate_approve`.
**Roles:** `role_list`, `role_save`.
**Runs:** `run_list`, `run_trace`, `run_trace_markdown`.
**Graph and timeline:** `fleet_graph` (nodes, observed edges, clusters),
`fleet_events_since`.
**Insights:** `insights_series` (name, range).
**Knowledge and memory:** `knowledge_status`, `knowledge_reindex`, `knowledge_search`,
`memory_append`, `memory_list`. The same three search and memory operations are
exposed as tools on `tervin mcp`.
**Isolation:** `isolation_probe` (docker, runsc, image), `isolation_defaults_save`.
**Providers and integrations:** `provider_key_save`, `provider_test`,
`integration_save`, `integration_test`, `integration_sync_now`, `notification_list`,
`notification_settings_save`.
**Identity:** `identity_begin_signin`, `identity_status`, `identity_signout`,
`scim_status`, `rbac_roles_save`.
**Review:** `git_graph`, `git_conflicts`, `git_resolve_hunk`, `git_rebase_plan`,
`git_rebase_run`, `git_blame_with_agent`, `git_stash_list`, `git_stash_apply`,
`git_stash_drop`, `pr_create`, `pr_read`, `launchpad_list`, `overlap_report`.
**Metrics:** `system_load` (machine and agents' share).

**Events:** `work://task-changed`, `work://spec-changed`, `work://gate-requested`,
`work://verdict`, `fleet://node`, `fleet://edge`, `knowledge://progress` (a count, no
total), `identity://observed`, `integration://state`. Thread and pane events are
unchanged.

## 7. The interface

### 7.1 The surface list

`SURFACES` in `App.tsx` becomes twelve entries with a `tab: boolean` flag on five. The
palette, the rail and the tab row all read it. `keymap.ts` binds `surface.*` on ⌘1 to
⌘5 for the tab five in tab order (Terminal, Board, Agents, Specs, Settings), then ⌘6 to
⌘9 and ⌘0 in rail order for Overview, Runs, Insights, Review and Ledger, and ⇧⌘8 and
⇧⌘9 for History and Debug, so every surface keeps a chord and the defect CLAUDE.md
records for History cannot recur. Settings keeps ⌘, as a second chord. The comments in `SURFACES` that record
why History and Tasks were where they were are kept, because they are history.

### 7.2 The chrome system

`ChromeTokens` gains: `glass`, `glassBorder`, `glassBlur`, `gradient`, `glowCyan`,
`glowViolet`, `glowAmber`, `scrim`, `diffAdd`, `diffDel`, `roleColours`, `elevation1..3`
and the radius set. Paper and Graphite set the glass and glow tokens to `none` and
`transparent`; the gradient to the flat accent. Glow's values are section 2.1 of the
design prompt. `chrome.test.ts` keeps its darkest-well clause for all three; a new
clause asserts that no selector applies a gradient, glow or blur without a live-state
class in its chain (`.is-running`, `.is-selected`, `.is-waiting`, `:focus-visible`,
`[data-live]`). `design-doc.test.ts` reads the third column back out of DESIGN.md.

### 7.3 Motion

`motion.test.ts` is rewritten, not deleted: ceiling 400ms; transitioned and animated
properties may include `transform` and `opacity`, never `left`, `top`, `width`, `height`,
`margin` or `padding`; every `@keyframes` used as an infinite loop must have a duration
between 1s and 2s and must be applied only under a live-state selector; every infinite
loop must have a matching `prefers-reduced-motion` rule that sets `animation: none`.
DESIGN.md's Interaction section carries the new table.

### 7.4 The surfaces

The Claude Design prompt has the pixels. This table has the data source and the honesty
rule per element that the pixels cannot carry.

| Surface | Data | Honesty clause |
|---|---|---|
| Overview | `task_list`, `gate_list`, `run_list`, `knowledge_status` | Knowledge shows a count with no total. |
| Terminal | Unchanged pane tree; Threads column from the store; graph from `fleet_graph` | Sparkline only where `CostSnapshot` reports tokens. Composer route always on screen. |
| Board | `task_list`, `task_move`, `launch_preview` | Bar only with criteria. Overlap badge from `overlap_report`, observed. |
| Agents | Deck and inbox unchanged in data, plus `gate_list` for deadline kinds | Deadline kind per row, never averaged. |
| Specs | `spec_list`, `spec_read`, `spec_validate`, `plan_gate_approve` | Unparsed lines shown raw. Executing only via a launch. |
| Runs | `run_list`, `run_trace` | "observed" label on any action Rules could see but not stop. |
| Insights | `insights_series` | Empty series says "No data yet". No projection. |
| Review | Existing plus section 10 | "Sends to github.com" on the PR tab. |
| Ledger | Unchanged | Wording test unchanged. |
| History | Unchanged | |
| Debug | Unchanged plus daemon state | |
| Settings | Sections in the prompt | Team says "nothing observed" until `identity.observed_at` is set. |

### 7.5 The launch modal

`launch_preview` runs when the modal opens and again on every field change, debounced
150ms, and returns: the runtime for the chosen model with its `Located` state (the four
arms, unproven never collapsed into not installed), the profiles for that runtime, the
branch name, the mounts, the docker and runsc findings, and the cost basis with its
numbers. The modal renders what it returns and nothing it invents. `task_launch` fails
with the runtime's own words and the modal shows them.

The model to runtime mapping is a table in `agent-runtime/src/models.rs`: Anthropic to
the Claude Code adapter, OpenAI to Codex, Google to the Gemini CLI ACP adapter, Local
to `LocalModelRuntime` with the model id the endpoint listed. The table is data and a
test asserts every provider in the modal's list has a row.

## 8. Isolation

Three tiers, one launcher. `agent-runtime/src/isolation.rs` wraps the adapter's argv:

- **Worktree:** unchanged; `git-service` creates `task/<slug>` from the base branch.
- **Container:** `docker run --rm -it --name tervin-<task> -v <worktree>:<worktree>
  -v <config_dir>:<config_dir> -e GIT_AUTHOR_NAME … -e PORT=<port> -w <worktree>
  <image> <argv…>`. The PTY drives the docker client, so Blocks, Rules and the Ledger
  observe exactly what they observe for a bare launch. docker is found through
  `tervin_core::binaries` and never assumed.
- **gVisor:** the same with `--runtime=runsc`, offered only when `docker info
  --format '{{json .Runtimes}}'` has been observed to list `runsc`. The observation is
  cached for the session and re-run on demand from Settings.

The image is a Settings default; Tervin ships none and says so. Mounts are decision 20
and are written into the Ledger row for the launch. `isolation_probe` is what the
modal and Settings read; both show the same answer because it is one function.

Tests: a real docker when present, skipped with the reason when absent, in the
existing `return early` form. `the_container_sees_the_worktree_and_nothing_above_it`
mounts a temp worktree and asserts `ls /` inside shows no home directory.

## 9. The terminal well

The mockups draw each command as a glass card with a 3px accent bar, an 18px header
row and a collapsible body, paths in cyan, inside a rounded glass panel. Today the well
is xterm.js 5.5 with the webgl, canvas, dom fallback chain, one marker per Block already
registered in `TerminalPane.tsx`, and a single decoration used for a cursor.

**The decision on the renderer is pending the research note at
`docs/research/2026-09-01-terminal-renderer-options.md`**, which compares three routes
against primary sources: xterm's decoration API for per-block backgrounds, headers and
cell recolouring; embedding libghostty as a native view under the webview; and a
Rust-owned grid through `alacritty_terminal` or `wezterm-term`. The owner has said the
renderer may change if that is what the look takes, and that stack changes for
performance are wanted. The provisional position, to be replaced by the note's
recommendation the moment it lands:

- Route 1, xterm decorations, keeps every invariant (scrollback in xterm, bytes never
  JSON, the fallback chain, the OSC scanner) and reaches the card look if a bottom-layer
  decoration can paint behind N rows and a top-layer one can host the header. It is the
  cheapest and the first to prototype.
- Route 2, libghostty, is the performance ceiling on macOS and the true glass, and it is
  the renderer replacement the gap list refused; it is chosen only if the note shows a
  third party can embed it today and the header row can still be drawn.
- Route 3, a Rust-owned grid, is chosen only if both above fail, because it rewrites
  the pump, the scanner's consumer and Block capture.

Whichever route wins, the requirement is measured, not asserted: sixty frames a second
of `yes` output with twelve panes open, and the decoration or view count that breaks
that number written into `docs/PERFORMANCE.md`.

## 10. Review in full

All in `git-service` first, then the panel. Each is a real git operation on a real
temporary repository in its tests.

| Tab | Backend | Notes |
|---|---|---|
| Changes | Existing hunk model, plus `overlap_report` | Verdict bar calls `task_verdict`; Approve and merge runs the merge from the worktree into the base and records `merged_commit`. |
| Graph | `git log --graph`-free: `git rev-list --parents --topo-order` into a DAG laid out by lane, one lane per worktree branch | Agent badge from the `runs` attribution joined on commit hash. |
| Conflicts | `git merge` into a scratch worktree, `git diff --diff-filter=U`, conflict blocks parsed from markers | Take ours, theirs, both, or an edited result; writes through `apply_patch`. |
| Rebase | `GIT_SEQUENCE_EDITOR` pointed at a script Tervin writes from the UI's plan; `git rebase -i` in the worktree | The plan is shown in full before it runs, which is the picker rule for a sequence. |
| Blame | `git blame --porcelain` joined with attribution | Names the agent and the Task, with a link to `run_trace`. |
| Stashes | `git stash list`, `show -p`, `apply`, `pop`, `drop` | |
| Pull requests | GitHub App through `reqwest` with the installation token; `pr_create`, `pr_read` | The header says where it sends and the body preview is shown in full before Create. |
| Launchpad | GitHub issues and PRs across known repos; `task_dispatch_from(issue)` | |
| Conflict prevention | `git status --porcelain=v2` per live worktree, intersected by path | Observed only; shown on the card, in Changes and in the Thread panel. |

## 11. Coordinator, dispatch, memory

**Coordinator.** `supervised_multi_agent` on a Spec launches a Planner Thread whose
`plan.proposed` events are parsed into proposed Tasks with roles and criteria. They sit
at the plan gate until `plan_gate_approve`, which creates them in Backlog. Handoff
rules on a role say which roles may receive a handoff from it; the existing
`thread_handoff` consults them. The subagent policy says whether a role may start
Threads of its own and under which mode. No Thread is launched without a gate answer
recorded in the Ledger.

**Dispatch sources.** `task_dispatch_from` accepts a failing test (from a Block's
diagnostics), a trigger (the Triggers list gains a Create task action), a selection
(path and line range), or an issue (Launchpad). Each prefills the New task sheet and
none launches anything.

**Port isolation.** `task_launch` allocates a free port from a configurable range and
sets `PORT` and `TERVIN_PORT` in the Thread's environment through `LaunchConfig.env`,
which already treats empty as removal. The card shows the port.

**Shared-resource warnings.** At launch and on every worktree status refresh, the
gitignored files present in the worktree root (`.env*`, `*.sqlite*`, `*.db`) and any
service the project's launch configuration names are listed, and a card whose worktree
shares one with another live Task shows the sentence.

**Cross-session memory.** `memory_append` and `memory_list` are MCP tools on
`tervin mcp`, scoped to the project root. An agent that learned something writes it;
the next agent's launch is told the path of the notes file Tervin renders from them at
`.tervin/memory/<project>.md`, read-only from block-engine's side. Nothing is injected.

**Cross-agent context.** `fleet_status` as an MCP tool returns the live Tasks, their
branches and their changed paths, so an agent can ask what the others are doing. The
overlap report is the same data read by the UI.

## 12. Deletions

All nine, with the files, and each removal moves its documents and tests in the same
commit because the consistency tests bind them:

| Item | Files |
|---|---|
| Onboarding | `ui/src/components/Onboarding.tsx`, `onboarding.dom.test.tsx`, `crates/tervin-app/src/onboarding.rs`, `onboarding_survey`, `onboarding_apply` |
| Remote integration installer | `RemoteIntegration.tsx`, `remote_integration_plan`, `crates/shell-integration/tests/remote_install.rs`, and the consent-exception paragraph in CLAUDE.md, which then names one exception |
| Update checking | `crates/tervin-app/src/update.rs`, `tests/update_check.rs`, `settings.updates.dom.test.tsx`, the AppMenu row |
| Distribution surface | `Casks/`, `Formula/`, `packaging/`, `site/`, `.github/workflows/release.yml`, `pages.yml`, `tag-on-version-change.yml`, `ui/src/lib/ci.autotag.test.ts`, the README install table, CONTRIBUTING's release runbook, the version anchor in `docs-consistency.test.ts` moving to Cargo.toml. **Done first, on 2026-09-01, together with the repository going private.** |
| First-run disclosure | The first-run paths in `ui/src/lib/disclosure.ts`; the capability model stays |
| Theme import | `theme_import_terminal`, `theme_image`, `ui/src/design/theme-image.ts` and its fixture and tests |
| Unicode picker | `UnicodePicker.tsx`, `ui/src/lib/unicode-table.ts` |
| Serial ports | The serial paths in `session-manager` |
| zellij | `zellij.rs`, `zellij_layout.rs`, `zellij_action*`, `palette.zellij`, and the zellij paragraph in CLAUDE.md's picker rule |

## 13. Tech stack changes

The owner asked for any change that makes the product faster and better. Each row is a
change with a measurement that decides it, because `docs/PERFORMANCE.md` is the only
document in the tree that argues from numbers and this follows it.

| Change | Why | Measure |
|---|---|---|
| Code-split the surfaces with `React.lazy` | Bundle evaluation is 158ms and the largest startup item that is Tervin's own. Only Board loads at launch. | Bundle evaluation before and after, five panes. |
| React Compiler on `ui/` | The board, the graph and the table re-render on every event; the compiler memoises without hand-written `useMemo`. | Commit count per second under twelve running Threads, React Profiler. |
| `sqlite-vec` for vectors | The knowledge pipeline needs nearest-neighbour search and SQLite is the store. A loadable extension, no second database. | Query time at 50k chunks. |
| Embeddings through the local model adapter | LM Studio and Ollama both serve `/v1/embeddings`; the adapter already speaks the dialect. Nothing leaves the machine unless the user points it at a remote endpoint. | Chunks per second. |
| The renderer, per section 9 | The pump was measured as the latency floor once; the renderer is the other half and the look needs it. | 60 fps of `yes` at twelve panes. |
| Docker through the CLI, not a daemon client crate | The PTY must be the observer; a client library would run the container where Rules cannot see it. | None; it is the honesty rule. |
| Graph in SVG to 200 nodes, canvas above | SVG nodes are focusable and the state matrix needs focus rings. | Frame time at 200 and 500 nodes. |
| Vite build unchanged, Tauri 2.11 unchanged, xterm 5.5 unchanged until section 9 decides | Nothing measured points at them. | |

## 14. Phases

Each phase leaves the tree green and usable, and each names the consistency tests it
trips so they move in the same commit.

1. **Deletions and the private repo.** Section 12. Trips `docs-consistency`, `docs.readme`,
   `docs.claudemd`, `ipc.registered`, `empty.dom`, `test-counts`, `exports.reachable`.
2. **The chrome and the shell.** Sections 7.1 to 7.3, the mark of section 15, every
   existing surface re-skinned. Trips `chrome`, `motion`, `design-doc`, `contrast`,
   `token-values`, `tokens`, `docs-consistency`, `surface-vocabulary`.
3. **The object model and the board.** Sections 5, 6 (Specs, Tasks, Launch with the
   worktree tier, Verdicts, Roles, Runs), the Board, Specs, Runs surfaces, the verdict
   bar. Trips `ipc.registered`, `docs.cratemap` (new crate `work-engine` named in
   ARCHITECTURE.md), `exports.reachable`, `empty.dom`.
4. **Isolation and providers.** Section 8, the model to runtime table, BYOK and Test
   connection, the full launch modal.
5. **The live picture.** The graph in both views, the timeline, the Agents table,
   Overview, Insights, the stats strip, the status bar with `system_load`.
6. **The coordinator and dispatch.** Section 11 except memory: coordinator, gates,
   automation, dispatch sources, port isolation, shared-resource warnings.
7. **Review in full.** Section 10. Trips `review.test`, `docs.cratemap` if `git-service`
   grows modules.
8. **Knowledge, memory, integrations and Team.** `crates/knowledge`, memory tools, the
   fleet tool, GitHub App, Slack, the seven trackers, notifications, identity, SCIM, RBAC.
   Trips `capability_surface` (every Partial says why).

The terminal well's renderer work (section 9) is its own track that starts in phase 2
with the prototype the research note names and lands when its number is measured.

## 15. The mark

The mark is the one in reference A: an italic T of two rounded bars, cyan to violet on
the 135 degree gradient, with a glow that is drawn at 0.9 at rest and 1.0 on hover in
Glow and not at all in the flat chromes, because a glow at rest is what the colour rule
forbids everywhere else and the wordmark is the one exception the specification grants.
The geometry is `assets/tervin-mark.svg` beside this document, in a 64-unit box: the
bar is a 42 by 11 stadium rotated minus 7 degrees about (33, 17.5), the stem an 11 by 36
stadium rotated 19 degrees about (32.5, 37), stem drawn first. It survives 16px. It
replaces `Mark.tsx`'s chevron, whose doc comment is kept and extended with why, and the
app icons in `crates/tervin-app/icons/` are regenerated from it.

## 16. Testing

The standard is unchanged: the real thing or a plain statement that it was not tested.
Real temporary git repositories for every Review operation. Real docker when present.
Real PTYs for the well. Real OIDC only behind an environment variable naming a
provider, skipped otherwise with the reason on screen in Settings. Every new
capability an adapter or integration declares absent says why, and
`capability_surface.rs` walks the new ones too.

## 17. Open questions the note or a prototype answers

1. Which renderer route reaches the block look at the frame rate the requirement names.
2. Whether `backdrop-filter` composites over a WebGL canvas in WKWebView at all.
3. The latency budget for graph and timeline updates at fifty live Threads, which no
   source document measured.
4. Whether LM Studio's embedding endpoint is fast enough to index a 5,000-file repo in
   the background without the user noticing.
