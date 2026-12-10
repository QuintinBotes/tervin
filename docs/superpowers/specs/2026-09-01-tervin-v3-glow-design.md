# Tervin v3: the engineering specification

Written 2026-09-01 against `b88ce26` on `remove-linux`. Every decision here was put to
the owner one at a time and answered; the decision log is section 2 and nothing later
contradicts it. **The v3 specification and the designs are the target. The existing
code, and Forge, are material: reused where a piece fits the target as it is, reshaped
where it nearly fits, replaced where it does not.** Nothing is kept for its own sake and
nothing is ported for its own sake. Where this document and the Claude Design output
disagree, this document wins on facts and the mockups win on pixels.

**Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `docs/DESIGN.md` before this.** This
document changes several of their rules on purpose; each change is named where it
happens.

## 0. Two rules that outrank the rest

**Everything the v3 specification describes is built, and everything in the morning
brief too.** Where a number has no honest source, build the most honest form of the same
feature. No feature is dropped, deferred without a phase, or replaced with a disabled
control.

**A live TODO list is kept at `docs/superpowers/TODO.md` and is never allowed to go
stale.** It is updated in the same commit as the work it describes. A session that ends
without updating it has not finished. No exceptions and no excuses.

## 1. Sources, in precedence order

1. The decision log, section 2.
2. `2026-09-01-tervin-v3-source-spec.md`, the v3 specification.
3. `2026-09-01-tervin-ade-morning-brief.md`, for the Review set, dispatch sources, port
   isolation, shared-resource warnings, memory and cross-agent context.
4. `assets/v3-mockups/`, references A to F; the two Paper Chrome images are not references.
5. `2026-09-01-tervin-v3-claude-design-prompt.md`, the pixel specification, and the Claude
   Design output when it arrives under `assets/`, which is then the pixel authority.
6. Forge, github.com/QuintinBotes/forge, for the shape of the board and spec model only.

## 2. The decision log

Twenty-two decisions taken by grilling, then fifteen more and nineteen accepted defaults
so that the implementing session asks nothing. This is the contract.

| # | Decision |
|---|---|
| 1 | **Three chromes, Glow by default.** Paper and Graphite stay selectable. Glow's blur, gradient and glow tokens are a superset of the chrome tokens; the flat chromes set them to none. Gradient and glow encode state and focus only. |
| 2 | **Forge's six subsystems are built in Rust and SQLite**: spec engine, coordinator, sandboxed runtime, hybrid knowledge, board, approvals. Forge's Python stack runs nowhere. |
| 3 | **Accounts are an optional layer.** Team (OIDC and SAML sign-in, SCIM, RBAC) is built and declared Partial until a sign-in is observed. Integrations, notifications and BYOK are built. The app runs without signing in. The repository is private. |
| 4 | **One `SURFACES` list, two renderings.** Tab row: Terminal, Board, Agents, Specs, Settings. Rail: Overview, Terminal, Board, Agents, Specs, Runs, Insights, Review, Ledger, History, Debug, Settings. Board is home. |
| 5 | **Spec is the parent, Task is the card.** Spec keeps `repos`, `execution_mode`, `skill_profile`. Plan folds into the Spec's task generation. |
| 6 | **Spec text in the repo**, `.tervin/specs/<slug>.md` with a frontmatter id; state in SQLite keyed by that id. |
| 7 | **Three board columns**: Backlog, In progress, Review & approval. Done cards leave on merge. Drag consults the transition table. |
| 8 | **The card's progress bar is drawn as specified** and its percentage is criteria met over criteria written. No criteria, no bar. |
| 9 | **Three isolation tiers, all built.** Worktree; Container needs docker on PATH; gVisor needs docker to report the `runsc` runtime. |
| 10 | **Model select is cross-provider and every row names its runtime.** Absent runtimes are greyed with the reason. Local models come from the existing local adapter. |
| 11 | **Cost is an estimate with its basis shown**: price per token times median tokens of past runs in the role. |
| 12 | **Roles carry handoff rules and a subagent policy**; the coordinator dispatches under gates. |
| 13 | **Graph has Threads and Roles views**; edges are observed handoffs or Spec to Task dispatch only. Timeline replays the stored event stream. |
| 14 | **Composer keeps the shipped form**: Agent or Terminal pressed pair, `@name` addresses a Thread, Send becomes Stop. |
| 15 | **Motion test rewritten**: ceiling 400ms, transform-only movement, loops 1s to 2s only under a live-state selector, a reduced-motion rule per loop. |
| 16 | **Review in full, in this change**: commit graph, merge editor, rebase, blame naming the agent, stashes, GitHub PRs. |
| 17 | **Launchpad and conflict prevention in.** |
| 18 | The governing rule of section 0. |
| 19 | **Delete all nine** from the morning list. Section 12. |
| 20 | **Container mounts**: the worktree read-write at the same path, the profile's runtime config directory read-write, git identity as environment, network on, nothing else. |
| 21 | **Status bar CPU and RAM**: machine totals on the bar, the agents' process-tree share on hover. |
| 22 | **Phase order**: section 14. |
| 23 | **Branching.** The explorer-search work was committed on its own (`0921e82`). Each phase is a branch off `main`, `v3-phase-<n>`, merged to `main` when green. |
| 24 | **Spec lifecycle has five states**: draft, clarifying, approved, executing, done. Done means every Task under it is done or cancelled and, where criteria exist, every criterion is met. |
| 25 | **Approval promotes.** A Task under an unapproved Spec is `backlog`; approval moves every Task under it to `ready_for_agent`; a Task with no Spec starts there; `ready` is reached only by hand and shows as "Held". Each move is a transition row with the approval as actor. |
| 26 | **Worktrees branch from the project's base branch at its tip**, after a fetch when a remote exists. The modal shows "from main at <sha>"; the name is editable. |
| 27 | **Approve and merge squashes by default, per project**: one commit titled with the Task, carrying the Spec id, a trace link and the agent as co-author. The project setting offers squash, merge commit, or rebase. |
| 28 | **Send back reopens** (`in_progress` with the note as the next prompt when the Thread is alive; otherwise `ready_for_agent` with the note attached). **Reject cancels** and keeps the worktree until archived. **Approve and merge deletes** the worktree and branch after the merge lands. Every verdict is a Ledger row. |
| 29 | **Secrets are environment variable names only.** Tervin resolves them through the login shell at the moment of use, Test connection reads them live, absent says "not set in your environment". Tervin writes no secret to disk. No Keychain. |
| 30 | **The container image comes from `.tervin/Dockerfile`**, read under the no-write guard, built by a "Build image" button that fills a pane with the `docker build` line and never runs it. One example Dockerfile ships in `docs/`. |
| 31 | **GitHub: token first, App as well.** Whichever is configured and observed working is used, and the PR tab says which. |
| 32 | **Trackers: pull to Backlog on demand, push status always for linked Tasks.** Nothing pulls or pushes without a link. |
| 33 | **The daemon's HTTP listener binds loopback only.** Sign-in callbacks work; SCIM from a hosted provider cannot reach it and the Team screen says so. Partial until a provisioning call is observed. |
| 34 | **Prices live in `prices.toml`** with an as-of date named on hover; a test fails when the file is older than ninety days; local models are priced zero. |
| 35 | **Four dependencies, pinned**: `lucide-react`, `dagre`, `sqlite-vec` through its Rust crate. Charts, drag and drop and the timeline are hand-rolled SVG on `drag.ts`. |
| 36 | **3.0.0 when phase 8 lands.** Until then the status notices say "3.0.0 in progress, builds as 2.2.0". |
| 37 | **The terminal well: decorations first, measured; then one xterm instance per finished Block as the second prototype; both shown running; a Rust-owned grid only if both fail the look, as its own phase.** xterm.js moves to 6.0 first and the ladder becomes webgl then dom. libghostty is not an option until it publishes a surface API. Section 11. |

**Accepted defaults.** Task key `<PREFIX>-<n>` with the prefix per project, default the
first four letters of the repository name in capitals. Port range 4000 to 4999,
configurable, checked free at launch. Deleting a Task with a live Thread is refused
with "Stop the agent first". Email is SMTP with the password as an environment variable
name. Slack is a one-way incoming webhook. Desktop notifications use the existing path.
The embedding model is chosen in Settings from the endpoint's list; none chosen means
full-text only and the Knowledge panel says so. The index walks gitignore-aware, text
files up to 1MB, skipping SECURITY.md's credential-file list. Insights retention is the
history retention window. Single-agent mode has no plan gate. With one identity the
signed-in identity is admin. The launch prompt names the task title and key, the spec
path, the role path, the criteria, the notes file path, the branch and the port, and
nothing else, ever. Docker present with no image set says "No image set in Settings".
CI and Dependabot stay. Spec slug is the kebab of the title, unique by suffix. A note is
required for Send back and Reject. Board automation rules are authored in Settings as
sentences with a loop guard of ten per rule per minute. Task kind and priority keep
Forge's sets as pills. Graph clusters per Spec are dagre compound nodes.

Two later instructions are decisions too: the terminal well may change renderer if that
is what the look takes (section 11), and the stack may change anywhere a change is
measurably faster (section 13).

## 3. The shape of the solution

Three layers, built in this order, each thin.

1. **A Glow design system**: tokens, then the components the specification's state
   matrix names, each built once with every state and tested once. Every surface is
   composed from these and nothing else draws a border, a pill or a glow by hand.
2. **Twelve surfaces**, one folder each under `ui/src/surfaces/`, each a composition of
   design-system components over one data hook. A surface holds no business rule.
3. **One work model**, `crates/tervin-work`, holding every rule: specs, tasks, the
   transition table, roles, gates, verdicts, the coordinator, automation, dispatch. The
   interface asks it and shows the answer.

Two new crates, and everything else lands in a crate that already owns the subject:

| New or changed | Holds |
|---|---|
| `crates/tervin-work` (new) | The work model above. Depends on `tervin-core`, `block-engine` (the store), `git-service` (worktrees), `rules-engine` (gates), `agent-runtime` (launch). |
| `crates/tervin-connect` (new) | Everything that talks outward: GitHub, the seven trackers, Slack, SMTP, OIDC and SAML, SCIM, the price table. Depends on `tervin-core` and `tervin-work`. Every call it makes is named on screen. |
| `crates/file-index` (grows) | Knowledge: chunking, full-text through the existing FTS5, vectors through `sqlite-vec`, embeddings through the local model adapter, fusion at k=60. It already walks the tree gitignore-aware. |
| `crates/agent-runtime` (grows) | `isolation.rs` (the three tiers), `models.rs` (provider to runtime), the launch prompt. |
| `crates/git-service` (grows) | The Review set: graph, conflicts, rebase, blame, stashes, overlap. |
| `crates/block-engine` (grows) | `spec_file.rs` read-only under the no-write guard; the new tables. |
| `crates/tervin-core` (grows) | `work.rs`: the ids and enums, so a vocabulary change is a compile error everywhere. |
| `crates/tervin-app` (grows) | The IPC of section 8.5, `system_load`, the daemon's loopback listener. |

The dependency direction stays one way and `tervin-core` still depends on nothing.

**The reuse map.** What exists and is used as is, or nearly:

| Existing | Used for |
|---|---|
| `Thread`, `ThreadState`, `CostSnapshot`, `ThreadLineage`, `thread_handoff` | A Task's running half; graph edges; cost. Gains `task_id`, `role`, `isolation`. |
| `runs` table and the hash chain | The Ledger; gains `task_id` and `spec_hash`. |
| `AgentDeck`, `ApprovalInbox`, `ThreadPanel`'s composer | The Agents surface's inbox and the Terminal composer, re-skinned. |
| `ReviewPanel`'s hunk model, `apply_patch`, attribution | The Changes tab. |
| `PlanSurface`'s reconstruction from `plan.proposed` | The plan gate's proposed task list. |
| `LocalModelRuntime`, `identify.rs`, `known_local_endpoints` | Local models in the Model list; embeddings. |
| `AgentProfile` | The Profile select and the container's config-directory mount. |
| `tervin_core::binaries` and `Located` | docker, runsc and every runtime's discovery. |
| `LaunchConfig.env` | Port and git identity into the Thread. |
| `drag.ts`, `reorder.ts` | Board drag, Threads reorder, rebase rows. |
| `renderer.ts` fallback chain, xterm markers per Block | The well, pending section 11. |
| `steprunner.ts` and the workflow listing | Board automation's actions run through the same consent door. |
| Triggers | Dispatch from a trigger; automation conditions. |
| `tervin mcp` | Knowledge, memory and fleet tools. |
| The design tests | Rewritten where a rule changes, kept everywhere else. |

What is replaced rather than reused: `Mark.tsx`'s chevron (section 15); the seven-item
`SURFACES` and its keymap rows; the Paper-first colour table in DESIGN.md; the
`TasksSurface`, whose two models (background tasks and `.tervin/` workflows) move to
the Deck's Background group and to Board automation.

## 4. The Glow design system

### 4.1 Tokens

`ChromeTokens` gains `glass`, `glassBorder`, `glassBlur`, `gradient`, `glowCyan`,
`glowViolet`, `glowAmber`, `scrim`, `diffAdd`, `diffDel`, `role.{planner,coder,tester,
reviewer,custom}`, `elevation1..3`, `radius.{panel,card,chip,modal,button}`. Glow's
values are the design prompt's section 2.1 to 2.3. Paper and Graphite set glass and glow
to `none`, gradient to their flat accent. The six control heights are the only heights.

### 4.2 Components

Built once in `ui/src/design/glow/`, each with idle, hover, focus, active and disabled
exactly as the prompt's state matrix says, and each with a dom test of those states:
`Panel`, `Card`, `Pill` (status, with its word), `Chip` (stat, with badge and sparkline),
`Button` (primary, ghost), `Segmented`, `Toggle`, `Select` (searchable, grouped),
`Field`, `Modal` (focus trap, return focus), `Toast`, `Sparkline`, `Bar` (criteria),
`Table` (48px rows, hairline), `Tabs`, `Rail`, `TopBar`, `Graph` (dagre, two views),
`Timeline`, `Chart` (line, bar), `DiffView` (unified, side by side), `Kebab`, `Empty`.
A component never branches on the chrome.

### 4.3 Motion and its test

`motion.test.ts` is rewritten, not deleted: ceiling 400ms; `transform` and `opacity`
may move, `left`, `top`, `width`, `height`, `margin` and `padding` may not; every
infinite `@keyframes` runs between 1s and 2s and only under a live-state selector
(`.is-running`, `.is-waiting`, `.is-selected`, `[data-live]`, `:focus-visible`); every
loop has a `prefers-reduced-motion` rule that stops it. `chrome.test.ts` keeps the
darkest-well clause for all three chromes and gains the same live-state clause for
gradient, glow and blur. `design-doc.test.ts` reads Glow's column back out of DESIGN.md.

## 5. The shell

`SURFACES` in `App.tsx` becomes twelve entries with a `tab` flag on five; the palette,
the rail and the tab row read it. Chords: ⌘1 to ⌘5 for Terminal, Board, Agents, Specs,
Settings; ⌘6 to ⌘9 and ⌘0 for Overview, Runs, Insights, Review, Ledger; ⇧⌘8 and ⇧⌘9
for History and Debug; ⌘, stays on Settings. The rail collapses to 64px and expands to
220px and persists. The top bar is the prompt's section 5: mark, tab row, palette pill,
default agent and model chip, git chip, token sparkline where reported, health dot
naming the daemon state, bell over the notification list, git identity with project.

## 6. The twelve surfaces

Pixels are in the prompt. This table is what each surface reads and the honesty clause
its pixels cannot carry.

| Surface | Reads | Clause |
|---|---|---|
| Overview | tasks, gates, runs, knowledge status | Knowledge is a count with no total. |
| Terminal | the pane tree, Threads, `fleet_graph` | Sparkline only where tokens are reported; the route is always on screen. |
| Board | tasks, `launch_preview`, `overlap_report` | Bar only with criteria; overlap badge observed. |
| Agents | the Deck, the inbox, gates | Deadline kind per row, never averaged. |
| Specs | specs, validation, the plan gate | Unparsed lines shown raw; executing only via a launch. |
| Runs | runs, traces | "observed" on any action Rules saw but could not stop. |
| Insights | series | Empty series says "No data yet"; nothing projects. |
| Review | section 10 | "Sends to github.com" on the PR tab. |
| Ledger | unchanged | Wording test unchanged. |
| History | unchanged | |
| Debug | unchanged, plus daemon state | |
| Settings | every section in the prompt | Team says "nothing observed" until it is. |

## 7. The flows

**Launch.** `launch_preview` runs on open and on every field change, debounced 150ms,
and returns the runtime for the chosen model with its `Located` arm, its profiles, the
branch and base sha, the mounts, the docker and runsc findings, the cost basis. The
modal renders what it returns and nothing it invents. `task_launch` creates the worktree
from the base branch, allocates the port, writes the Ledger row with mounts and spec
hash, composes the launch prompt from the accepted default, and starts the Thread. A
failure is shown in the runtime's own words.

**Verdict.** Approve and merge, Send back, Reject, per decisions 27 and 28. A drag into
Review & approval creates the gate request; the verdict bar answers it.

**Plan gate.** In supervised multi-agent mode a Planner Thread's `plan.proposed` events
become proposed Tasks with roles and criteria on the Specs surface; Approve task list
creates them in Backlog; nothing launches before that.

**Dispatch.** From Backlog, a failing test, a trigger, a selection, or an issue, each
prefilling the New task sheet and none launching.

**Drag.** Drop targets are `legalTargets(src)` intersected with the column's statuses;
the Rust side re-validates on write; a drop into In progress opens the launch modal.

## 8. The work model

### 8.1 Vocabulary, in `tervin-core/src/work.rs`

`SpecId`, `TaskId`, `RoleId`; `SpecStatus { Draft, Clarifying, Approved, Executing,
Done }`; `TaskStatus` with Forge's eight; `ExecutionMode`; `Isolation { Worktree,
Container, Gvisor }`; `GateKind { Spec, Plan, Pr }`; `Verdict`; `Role { id, name,
colour, default_mode, instructions, handoff_rules, subagent_policy }`. `Thread` gains
`task_id`, `role`, `isolation`.

### 8.2 The spec file

`.tervin/specs/<slug>.md`: frontmatter `id`, `title`, `repos`, `execution_mode`,
`skill_profile`; sections Requirements, Acceptance criteria (a checklist whose items may
name a test), Open questions (each with an optional `resolution:` line), Constraints,
Decisions. Written only by `spec_save` on explicit Save. Lines the parser cannot
classify are kept under `raw` and shown.

### 8.3 Tables

`specs`, `spec_questions`, `tasks`, `task_transitions`, `task_criteria`, `roles`,
`verdicts`, `gate_requests` (with `deadline_kind`), `notifications`,
`knowledge_chunks` (FTS5 external content), `knowledge_vectors` (`sqlite-vec`),
`memory_notes`, `identity` (with `observed_at`), `integrations`; and `runs` gains
`task_id` and `spec_hash` inside the hash chain. Columns follow the field names above.

### 8.4 The transition table

Forge's `TASK_STATUS_TRANSITIONS` verbatim in `tervin-work`, mirrored in
`ui/src/lib/board.ts`, and `board.transitions.test.ts` reads both and fails on any
difference. Column mapping: Backlog holds `backlog`, `ready`, `ready_for_agent`; In
progress holds `in_progress`, `blocked`; Review & approval holds `in_review`.

### 8.5 IPC

Grouped by noun, every command in `generate_handler!` with an `invoke()` caller:
`spec_*` (list, read, save, approve, resolve_question, validate); `task_*` (list, create,
update, move, archive, delete, criteria_set, dispatch_from, launch, verdict);
`launch_preview`; `gate_*` (list, answer); `plan_gate_approve`; `role_*` (list, save);
`run_*` (list, trace, trace_markdown); `fleet_*` (graph, events_since, status);
`insights_series`; `knowledge_*` (status, reindex, search); `memory_*` (append, list);
`isolation_*` (probe, defaults_save); `provider_*` (key_save, test); `integration_*`
(save, test, sync_now); `notification_*` (list, settings_save); `identity_*`
(begin_signin, status, signout); `scim_status`; `rbac_roles_save`; `git_*` (graph,
conflicts, resolve_hunk, rebase_plan, rebase_run, blame_with_agent, stash_list,
stash_apply, stash_drop); `pr_*` (create, read); `launchpad_list`; `overlap_report`;
`system_load`. Events: `work://task-changed`, `work://spec-changed`,
`work://gate-requested`, `work://verdict`, `fleet://node`, `fleet://edge`,
`knowledge://progress`, `identity://observed`, `integration://state`.

## 9. Services

**Isolation.** One launcher in `agent-runtime/src/isolation.rs` wraps the adapter's
argv. Container: `docker run --rm -it -v <worktree>:<worktree> -v <config>:<config> -e
GIT_AUTHOR_NAME … -e PORT=<n> -w <worktree> <image> <argv…>`; the PTY drives the docker
client so Blocks, Rules and the Ledger observe as for a bare launch. gVisor adds
`--runtime=runsc`, offered only after `docker info` has been observed to list it. docker
is found through `binaries`. The image is decision 30. Tests use real docker when present
and return early with the reason when absent.

**Knowledge.** In `file-index`: chunk text files, full-text through FTS5, vectors through
`sqlite-vec`, embeddings through the local model adapter's `/v1/embeddings`, reciprocal
rank fusion at k=60. `knowledge_search`, `memory_append`, `memory_list` and
`fleet_status` are tools on `tervin mcp`. The notes file `.tervin/memory/<project>.md`
is rendered from `memory_notes` and its path is what an agent is told.

**Connect.** GitHub (token and App), the seven trackers, Slack, SMTP, OIDC, SAML, SCIM,
each an adapter in `tervin-connect` with a `test()` that returns words and a timestamp,
a state row, and a capability declaration that is Partial until observed. Every request
names its destination on screen. Prices from `prices.toml`, decision 34.

**Metrics.** `system_load` reads machine CPU and memory and the summed process trees of
live panes, once a second while the status bar is visible.

## 10. Review

In `git-service`, each on a real temporary repository in its tests:

| Tab | How |
|---|---|
| Changes | Existing hunks, plus attribution per hunk, the verdict bar, the overlap panel. |
| Graph | `git rev-list --parents --topo-order` into a DAG, one lane per worktree branch labelled with agent and Task; agent badge from attribution on the commit hash. |
| Conflicts | Merge into a scratch worktree, parse conflict markers, resolve per block, write through `apply_patch`. |
| Rebase | The plan shown in full, then `GIT_SEQUENCE_EDITOR` pointed at a script Tervin writes from it. |
| Blame | `git blame --porcelain` joined with attribution, linked to `run_trace`. |
| Stashes | list, show, apply, pop, drop. |
| Pull requests | `tervin-connect` GitHub; body prefilled from the spec and trace, shown in full before Create. |
| Launchpad | Issues and PRs across known repos; Dispatch creates a Task. |
| Overlap | `git status --porcelain=v2` per live worktree, intersected by path. |

## 11. The terminal well

The mockups draw each command as a glass card with an accent bar, a header row and a
collapsible body, paths in cyan, inside a rounded glass panel.
`docs/research/2026-09-01-terminal-renderer-options.md` compared three routes against
primary sources and the owner decided (decision 37): **decorations first, measured, with
the two-instance variant as the second prototype, and a Rust-owned grid only if both
fail the look.**

What the note established, and what the work therefore is:

- **xterm.js decorations reach every painted element** with the API already in use, and
  every invariant survives. The well is a glass panel in the chrome around the terminal;
  the card background is one bottom-layer `backgroundColor` decoration per row in a flat
  colour; the accent bar, avatar, label, summary, duration and pill are DOM inside one
  decoration element per Block hosted by a React portal; cyan paths are
  `foregroundColor` decorations per span driven by the link provider's own matcher. What
  decorations cannot do is layout: the header sits over the command's own prompt line,
  a collapsed Block keeps its rows' height behind a curtain, and the tint is flat. This
  is **form A**.
- **One xterm instance per finished Block**, with the live shell in the last one, gets
  an inserted header and a true collapse without a grid rewrite, at a cost in mount time
  and in everything that spans a pane: vi-mode scrollback, search, the replay on
  reattach, and a TUI that opens mid-Block. This is **form B by another means** and is
  the second prototype.
- **A Rust-owned grid** (`wezterm-term` as a git dependency, or `alacritty_terminal`
  0.26 with `OscScanner` kept beside it) is the only route where layout is Tervin's own,
  and it is a new terminal: two invariants, the seven addons, the fallback ladder and 51
  UI test files. It is built only if both prototypes fail, as its own phase.
- **libghostty is not embeddable by third parties today**; its header says so, only the
  VT parser is published, it would own the PTY, and blur cannot reach a native view.
  Revisited only when a versioned surface API exists.
- **xterm.js 6.0 removed the canvas renderer.** The ladder becomes `webgl` then `dom`,
  and the upgrade lands before decorations multiply, because two pinned addons are
  already built from the 6.0 commit.

The measurements, each written into `docs/PERFORMANCE.md` on the harness it already
uses: the blur's frame cost over a WebGL canvas under a streaming build; per-row
decorations at 500 Blocks of 20 rows, with what `handles.marks`' bound becomes; whether
a translucent tint can sit behind glyphs with `allowTransparency`; selection, copy,
search and IME behaviour under an overlaid header; per-instance mount cost and the four
pane-spanning features under form B; reflow churn of path decorations; and sixty frames
a second of `yes` output at twelve panes for whichever form is chosen. Both forms are
shown to the owner running, and the owner chooses.

## 12. Deletions

All nine, each with its documents and tests in the same commit. **Distribution surface:
done at `7bd9515`.** Remaining: onboarding (`Onboarding.tsx`, `onboarding.rs`, its IPC);
the remote integration installer (`RemoteIntegration.tsx`, `remote_integration_plan`,
`remote_install.rs`, and CLAUDE.md's consent paragraph, which then names one exception);
update checking (`update.rs`, its test, the AppMenu row); first-run disclosure paths in
`disclosure.ts`; theme import (`theme_import_terminal`, `theme_image`, `theme-image.ts`);
the Unicode picker and `unicode-table.ts`; serial ports in `session-manager`; zellij
(`zellij.rs`, `zellij_layout.rs`, `zellij_action*`, `palette.zellij`, CLAUDE.md's
paragraph); `ROADMAP.md` marked superseded.

## 13. Stack changes, each with the measurement that decides it

| Change | Measure |
|---|---|
| Code-split surfaces with `React.lazy`; only Board loads at launch. Bundle evaluation is 158ms and the largest startup item that is Tervin's own. | Bundle evaluation, five panes, before and after. |
| React Compiler on `ui/`. | Commits per second under twelve running Threads. |
| `sqlite-vec` statically linked. | Query time at 50k chunks. |
| Embeddings through the local adapter. | Chunks per second. |
| The renderer, section 11. | 60 fps of `yes` at twelve panes. |
| Docker through the CLI in the PTY, never a client crate. | None; the honesty rule. |
| Graph in SVG to 200 nodes, canvas above. | Frame time at 200 and 500 nodes. |

## 14. Phases

Each leaves the tree green and usable and names the consistency tests it trips.

1. **Deletions and the private repo.** Section 12. Trips `docs-consistency`,
   `docs.readme`, `docs.claudemd`, `ipc.registered`, `empty.dom`, `exports.reachable`.
2. **The design system and the shell.** Sections 4, 5, 15; every existing surface
   re-composed from the new components. Trips `chrome`, `motion`, `design-doc`,
   `contrast`, `token-values`, `tokens`, `surface-vocabulary`, `docs-consistency`.
3. **The work model and the board.** Sections 7, 8 with the worktree tier; Board, Specs,
   Runs; the verdict bar. Trips `ipc.registered`, `docs.cratemap`, `exports.reachable`,
   `empty.dom`.
4. **Isolation and providers.** Section 9 isolation, `models.rs`, BYOK and Test
   connection, the full launch modal.
5. **The live picture.** Graph, timeline, Agents, Overview, Insights, stat chips,
   status bar.
6. **The coordinator and dispatch.** Plan gate, handoff rules, subagent policy,
   automation, dispatch sources, port isolation, shared-resource warnings.
7. **Review in full.** Section 10.
8. **Knowledge, memory, connect and Team.** Section 9 knowledge and connect. Trips
   `capability_surface`.

The renderer track starts in phase 2 with the prototype the note names and lands when
its number is measured.

## 15. The mark

The mark in reference A: an italic T of two rounded bars, cyan to violet on the 135
degree gradient, glow at 0.9 at rest and 1.0 on hover in Glow, none in the flat
chromes. Geometry in `assets/tervin-mark.svg`, a 64-unit box: bar 42 by 11 rotated
minus 7 degrees about (33, 17.5), stem 11 by 36 rotated 19 degrees about (32.5, 37),
stem first. It survives 16px. It replaces `Mark.tsx`'s chevron, whose doc comment is
kept and extended with why, and the app icons are regenerated from it.

## 16. Testing

The real thing or a plain statement that it was not tested: real PTYs, real temporary
git repositories, real docker when present, real endpoints behind environment variables
and skipped with the reason otherwise. Every design-system component has a dom test of
its states. Every new capability declaration says why when it is not Supported.

## 17. Open questions a prototype answers

The seven measurements of section 11, which decide between form A and form B; the
graph and timeline latency at fifty live Threads; whether LM Studio's embedding endpoint
indexes a 5,000-file repo unnoticed in the background. No decision is open.
