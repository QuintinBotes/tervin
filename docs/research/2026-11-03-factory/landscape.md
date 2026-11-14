# Landscape, late 2026: what the strongest agent-native tools ship, and what the 26 specs do not name

Written 2026-11-03 by the landscape researcher. Read-only. Every product claim carries a
source; "official" means the vendor's own docs or changelog, "secondary" means a third-party
page and is marked as such. Every "the specs do not name X" claim is a grep over
`~/Projects/tervin/specs/*/spec.md` (counts below) plus a read of all 26.
Tree facts are `path:line` at commit 4a5c3a9.

## 0. Method and evidence base

- Read: `goal.md`, `critic-rules.md`, all 26 `specs/NNN-*/spec.md` (1436 lines total).
- Keyword census over the specs (files matching, case-insensitive): `phone 0`, `mobile 0`,
  `routine 0`, `cron 0`, `webhook 0`, `best-of 0`, `compare 0`, `session tree 0`, `artifact 0`,
  `browser 0`, `wiki 0`, `app-server 0`, `A2A 0`, `steer 0`, `self-host 0`, `OSC 0`,
  `attention 0`, `headless 0`, `SDK 0`, `OpenTelemetry 0`, `Guardian 0`, `elicit 0`,
  `MCP Apps 0`, `retry 0`; `remote 2` (both Warden/embedding, not remote control), `schedul 1`
  (014, as a refusal), `cloud 1` (019, as a refusal), `trigger 1` (012 dispatch source),
  `fork 2` (017 Muse `session/fork`, 024 git fork), `notif 2` (015 matrix, 003 MSP),
  `budget 1` (018 Orbit's), `cost 4`, `queue 3` (013 merge queue), `subagent 4`, `ACP 8`,
  `MCP 9`, `AGENTS.md 2` (003, 004).
- Tree greps that the findings rest on:
  - `crates/agent-runtime/src/acp/protocol.rs:25` `pub const PROTOCOL_VERSION: u32 = 1;`
  - `crates/tervin-app/src/mcp_server.rs:72` `pub const PROTOCOL_VERSION: &str = "2025-06-18";`
  - `crates/agent-runtime/src/codex/runtime.rs:221-222` `native_permission_bridge:
    Unsupported { reason: "`codex exec` is non-interactive: it has no approval request to
    answer, so Tervin Rules cannot gate it. ..." }`; `:227-228` `hooks: Unsupported { reason:
    "Codex has its own hook system with its own trust model, which Tervin does not drive." }`;
    `:230` `subagents: CapabilityLevel::Unknown`; `codex/mod.rs:1` "over `codex exec --json`";
    `codex/normalize.rs:5` captured against codex-cli **0.146.0**.
  - `crates/agent-runtime/src/claude/hooks.rs`: the only hook event string in the file is
    `"PreToolUse"` (eleven occurrences, no other event); decisions emitted are `deny` and
    `defer` (`:120-126`).
  - `docs/AGENTS.md:639-640` "Under ACP, Tervin hosts the agent's filesystem and command work,
    which is what makes the gate cover them" (`fs/read_text_file`, `fs/write_text_file`).
  - `docs/AGENTS.md:389` "Under ACP a prompt sent mid-turn is refused rather than queued".
  - `crates/terminal-core/src/osc.rs:582` scans `777;...` payloads; no `notify`/`OSC 9` reader
    found in `terminal-core/src`.
  - `crates/tervin-core/src/events.rs:218` `CostSnapshot`; `:513` `CostUpdated`.
  - Tervin already ships `tmux -CC` (CLAUDE.md Layout: `crates/tervin-app ... tmux -CC`).

## 1. Product survey (2-4 features each that bear on the goal)

### Claude Code (official: code.claude.com)
1. **Remote Control**: a local session driven from claude.ai/code or the mobile app; "Claude
   keeps running locally the entire time"; subagent progress syncs across devices. Changelog
   2.1.317 (Nov 3 2026) still fixing fork names and idle detection in `claude remote-control`.
   https://code.claude.com/docs/en/remote-control , https://code.claude.com/docs/en/changelog
2. **Channels + permission relay**: an MCP server pushes events into a running session
   (Telegram, Discord, iMessage, fakechat in preview); "Channel servers that declare the
   permission relay capability can forward these prompts to you so you can approve or deny
   remotely"; "Anyone who can reply through the channel can approve or deny tool use in your
   session"; "no channel runs until a user opts it in for the session with `--channels`".
   https://code.claude.com/docs/en/channels
3. **Cloud scheduled tasks (formerly routines)**: triggers are Schedule, API (bearer POST) and
   GitHub events; run on Anthropic cloud or a self-hosted environment; effort level per routine
   (2.1.312). https://code.claude.com/docs/en/routines
4. **`--worktree` with four host-enforced isolation checks** (file edits, command cwd, git
   redirects, command shape), `isolation: worktree` subagents, `WorktreeCreate`/`WorktreeRemove`
   hooks that replace git, `--worktree "#1234"` to branch from a PR, `.worktreeinclude`.
   https://code.claude.com/docs/en/worktrees
5. **Agent teams** (experimental, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`): shared task list,
   `SendMessage`, split panes via tmux or iTerm2 (`tmux -CC` is "the suggested entrypoint"; "Split-
   pane mode isn't supported in ... Ghostty"); `TeammateIdle`, `TaskCreated`, `TaskCompleted`
   hooks where exit 2 blocks; "A teammate can't approve a permission prompt or supply consent on
   your behalf". https://code.claude.com/docs/en/agent-teams
6. **Hooks**: 33 events (SessionStart, Setup, UserPromptSubmit, UserPromptExpansion, PreToolUse,
   PermissionRequest, PermissionDenied, PostToolUse, PostToolUseFailure, PostToolBatch,
   Notification, MessageDisplay, SubagentStart, SubagentStop, TaskCreated, TaskCompleted, Stop,
   StopFailure, TeammateIdle, InstructionsLoaded, ConfigChange, CwdChanged, DirectoryAdded,
   FileChanged, WorktreeCreate, WorktreeRemove, PreCompact, PostCompact, PreModelSwitch,
   PostModelSwitch, Elicitation, ElicitationResult, SessionEnd); `permissionDecision`
   allow/deny/ask/defer; `updatedInput` "replaces a tool's arguments before it runs"; matching
   hooks "run in parallel"; the page does not say how conflicting `updatedInput` rewrites are
   ordered. Changelog 2.1.314: Bash-matching hooks on Monitor commands "can block or ask, but
   cannot approve or rewrite". 2.1.304: mods' `tool.check` can answer `decider: "person"` "so
   only the permission dialog or a host callback can approve the ask". 2.1.307: OpenTelemetry
   `claude_code.safety_event` per stopped/prompted tool call. https://code.claude.com/docs/en/hooks
7. **Checkpointing**: "Once Claude has edited a file with its file editing tools in your
   conversation, `/rewind` undoes changes that Bash commands make to that file afterward. A file
   that only Bash commands changed isn't tracked"; background subagent edits are not restored.
   https://code.claude.com/docs/en/checkpointing
8. **Cost**: `/usage`, pooled group budgets (2.1.316), cost admin API `GET
   /v1/organizations/analytics/cost` (2.1.317); `/code-review ultra` deep cloud review.

### OpenAI Codex (official: learn.chatgpt.com, formerly developers.openai.com/codex)
1. **App-server**: "the interface Codex uses to power rich clients, such as the Codex VS Code
   extension"; stdio JSONL default, unix socket, experimental `ws://` with `--ws-auth`;
   `initialize`/`initialized`; `thread/start` takes `model`, `cwd`, `approvalPolicy`, `sandbox`;
   `turn/start`, **`turn/steer`** ("adds input to an active turn"), `thread/fork`
   (`ephemeral: true`), `thread/resume`, `hooks/list`, thread sources `subAgent`,
   `subAgentReview`, `subAgentThreadSpawn` with `parentThreadId`/`ancestorThreadId`; server
   request **`item/permissions/requestApproval`**; `codex app-server generate-json-schema --out`.
   https://learn.chatgpt.com/docs/app-server . Secondary (PR #6758 and a 2026-05 survey):
   `item/commandExecution/requestApproval` and `item/fileChange/requestApproval` are server-to-
   client requests the client answers with a `decision`.
   https://github.com/openai/codex/pull/6758 , https://zenn.dev/suwash/articles/codex-app-server_20260514
2. **`codex mcp-server` deprecated Aug 2026, removed Sept 5 2026** in favour of the app server
   (changelog, relayed by search). https://learn.chatgpt.com/docs/changelog
3. **Worktrees**: 0.154.0 managed worktrees in `codex exec` and worktree listing; "Worktree
   feature flag retired" (0.164.0, Oct 23); session picker repository filter for linked
   worktrees (0.165.0). Thread forks: "Full agent forks keep parent history by default" (0.164.0).
4. **Hooks and plugins**: "Reported working directories in PreToolUse hooks" (0.166.0, Oct 29);
   "Observation-only model request lifecycle hooks" (0.164.0); plugin process host with bounded
   V8 for UI plugins (0.166.0); "App routing for curated Agent Plugins" (0.164.0).
5. **Guardian review**: "Routed state-changing multi-agent calls through Guardian review"
   (0.166.0); "Approval blocking time is measured per turn" (0.164.0). Cost: "native dollar
   thread usage for ENT26 plans" (0.166.0). `codex queue --resume` (0.166.0).

### Cursor (official: cursor.com/changelog)
1. **Agents Window** (3.0, Apr 2 2026): agents "locally, in worktrees, in the cloud, and on
   remote SSH". 2. **`/worktree`** "creates a separate git worktree so changes happen in
   isolation". 3. **`/best-of-n`** "runs the same task in parallel across multiple models, each
   in its own isolated worktree" then compares. https://cursor.com/changelog/3-0
4. Secondary: Bugbot (automated PR review), 3.11 "agent transcript search" and cloud-agent
   hooks. https://www.digitalapplied.com/blog/cursor-3-11-side-chats-agent-transcript-search-2026

### Warp / Oz (official: warp.dev newsroom, Feb 10 2026)
1. Cloud agents in "sandboxed cloud environments powered by Docker". 2. "schedule recurring
   workflows"; launch "interactively or programmatically". 3. Each run "creates a shareable link
   and audit trail"; self-hosted for enterprise. 4. "deeply integrated into Warp Terminal".
   https://www.warp.dev/newsroom/2026/2/10/warp-launches-oz-the-orchestration-platform-for-cloud-coding-agents
   Secondary: orchestrates third-party CLI agents (Claude Code, Codex) since May 2026; Oz CLI
   `oz agent run-cloud`. https://blog.sandbase.ai/warp-agent-cli-oz-local-cloud-agents-2026/

### Devin / Cognition (official: docs.devin.ai)
1. **Session trees**: parent sessions list children (Sept 23 2026); children "start with a
   summary of their parent's context" (Sept 25); managed sessions each in its own VM.
   https://docs.devin.ai/release-notes/2026 , https://docs.devin.ai/work-with-devin/advanced-capabilities
2. **Devin Review closes the loop**: "When a running Devin session opened the PR, Devin Review
   sends findings to that session to fix before posting them as comments" (Sept 30).
3. **Budgets** hierarchy with sub-budget limits (Oct 30); ACUs per merged PR (Oct 7).
4. **Automations preflight**: "run a preflight script before each trigger and skip runs that
   don't pass" (Sept 30). 5. **`devin acp`**: "speaks JSON-RPC over stdio", launched by Zed from
   the ACP registry. https://docs.devin.ai/cli/acp/zed.md

### Zed (official: zed.dev/docs)
1. External agents over ACP: Claude, Codex, OpenCode, Copilot, Cursor, Pi, Gemini CLI,
   Poolside; installed from the **ACP Registry** (`zed: acp registry`). 2. "Zed-configured MCP
   servers may be forwarded to External Agents over ACP". 3. Imported threads restore. 4. "Zed
   ACP/tool forwarding permissions may apply; native tool permissions depend on the agent".
   https://zed.dev/docs/ai/external-agents . Secondary: steering is "only available for the Zed
   Agent, since Zed can't detect turn boundaries for external agents".
   https://zed.dev/docs/ai/agent-panel

### Factory (official: docs.factory.com)
1. **`droid exec` autonomy tiers** with named permissions: no flag = read-only; `--auto low`
   edits only; `--auto medium` adds installs, builds, tests, `git commit`, blocks `git push`;
   `--auto high` adds remote writes; `--skip-permissions-unsafe` cannot combine with `--auto`.
2. **`stream-jsonrpc`**: "your client receives `droid.request_permission` requests and must
   answer them". 3. **`droid rules check --command '<cmd>' --json`** previews a policy decision.
4. **`--mission`** orchestrator with `--worker-model` and `--validator-model`.
   https://docs.factory.com/cli/droid-exec/overview

### Google Antigravity and Jules (official: developers.googleblog.com)
1. Manager surface to "spawn, orchestrate, and observe multiple agents". 2. **Artifacts**:
   "task lists, implementation plans, screenshots, and browser recordings"; comment on an
   Artifact and the agent "will incorporate your input without stopping its execution flow".
   https://developers.googleblog.com/build-with-google-antigravity-our-new-agentic-development-platform/
3. Jules: CLI + API (`approvePlan`); scheduled tasks named only in secondary sources.
   https://jules.google/docs/cli/reference.md (secondary summaries: venturebeat, morphllm).

### GitHub Agent HQ (official: github.blog, Oct 28 2025, rolling out 2026)
1. Mission control "to assign, steer, and track the work of multiple agents from anywhere".
2. Branch controls over when CI runs on agent code. 3. Custom agents as source-controlled
   AGENTS.md. 4. Control plane: audit logging, which agents and models are permitted.
   https://github.blog/news-insights/company-news/welcome-home-agents/

### Terminals: cmux, Ghostty, WezTerm
1. **cmux** (libghostty, macOS): notifications "fire automatically through standard terminal
   escape sequences, specifically OSC 9/99/777"; "notification rings around panes, unread
   sidebar badges"; sidebar "shows git branch, working directory, ports"; browser pane "with a
   scriptable API" (navigate, snapshot DOM, click, read console/network); "Any agent that
   supports hooks or OSC works, including Claude Code, Codex, OpenCode, and pi"; Claude Code
   teams become native panes. https://cmux.com/
2. Ghostty: Claude Code desktop notifications by default; "does not track agents or worktrees"
   (secondary). WezTerm: no agent-aware features (secondary).
   https://codex.danielvaughan.com/2026/04/29/agent-aware-terminals-codex-cli-warp-cmux-ghostty-choosing-terminal-emulator/

### Others worth one line
- **Emdash** (YC W26, Apache-2.0): auto-detects Claude Code, Codex, Cursor, OpenCode, Amp,
  Devin, Qwen Code, Droid, Copilot; worktree per task; "Review diffs, create pull requests,
  inspect CI checks, and merge from one place"; installs "marker-tagged" lifecycle hooks into
  the agent's user config. https://github.com/generalaction/emdash
- **Superset** (ELv2): CLI, TypeScript SDK and MCP server for programmatic control (secondary).
  https://superset.sh/compare/agent-orchestrator-alternative
- **Conductor** (Mac): parallel Claude/Codex/Cursor agents, one worktree each, unified
  review/merge, user's own subscriptions (all secondary). https://addyosmani.com/blog/code-agent-orchestra/
- **Amp**: synced/shareable threads, Orbs (remote machines), named subagents, Puck (all
  secondary, conflicting on pricing/handoffs). https://www.aiagentslist.io/agents/amp-code
- **Kiro** (AWS): EARS requirements.md, design.md, tasks.md; hooks in `.kiro/hooks/*.json`;
  PreToolUse exit 2 blocks. https://kiro.dev/docs/hooks/ , https://kiro.dev/docs/cli/hooks

## 2. The list that matters: capabilities a really amazing 2026 app has that the 26 specs do not name

Ranked by how much of goal items 2-4 each closes. For each: who ships it, the spec evidence,
whether it fits the honesty and consent rules, and what to write where.

### G1. Codex gated through the app-server, not observed through `codex exec --json` (P1)
- **Ships**: Codex app-server `thread/start{approvalPolicy,sandbox}`, server requests
  `item/permissions/requestApproval` (official) and `item/commandExecution/requestApproval`,
  `item/fileChange/requestApproval` (secondary); `turn/steer`; `thread/fork`; `hooks/list`.
- **Specs**: `app-server 0`. Spec 003 Context line 10 describes Codex as "`exec --json`,
  `debug models`" and no spec moves it. Goal item 2 names "whatever Codex's app-server offers,
  if it offers one". The tree: `codex/runtime.rs:221-222` declares the bridge `Unsupported`
  because `codex exec` is non-interactive; `normalize.rs:20,28` already reads the app-server
  schema for item names, so the vocabulary is half in.
- **Fit**: exactly the honesty rule's shape. Codex becomes a real gate only after a denial test
  against the real binary (mirror of 003 FR-002 and SC-002); until then `Partial` with the
  note. Consent unchanged (same process, same stdio).
- **Write**: a sibling of 003, "Codex app-server runtime adapter": `crates/agent-runtime/src/
  codex/app_server.rs` speaking JSON-RPC over stdio to `codex app-server`, `approvalPolicy`
  never `never`/bypass, every `*/requestApproval` through the Rules arbiter, `turn/steer` as a
  declared capability, `thread/fork`/`thread/resume` for resume, schema fingerprint from
  `generate-json-schema` as 003 does for MSP; `exec --json` kept as the headless path. Test:
  scripted `codex app-server` fixture over a real pipe; a denied command leaves no file.
  Without this, "three equal hosts" has one host drawn observed while a gate exists.

### G2. Answer a Tervin gate from a phone (remote approval / permission relay) (P2)
- **Ships**: Claude Remote Control (local session, remote driver), Channels permission relay
  ("forward these prompts to you so you can approve or deny remotely"), Codex app-server over
  `ws://` + `codex --remote`, Agent HQ "from anywhere", Devin mobile.
- **Specs**: `phone 0`, `mobile 0`; 015 US2 has a notifications matrix and "the bell's list"
  but no answer path; 016 item 7 has the Unattended runs panel.
- **Fit**: fits **only** with a user-attached destination named on screen, because a gate
  request leaving the machine is exactly what SECURITY.md forbids by default. The honest form:
  (a) the approval sheet's text (command, path, rule, reason) and nothing else travels; (b) a
  channel is a `.tervin/`-style consented member with `test()` per 015; (c) the Ledger row
  records `answered via <channel>` as an external actor like `mcp` does
  (`mcp_server.rs:276-288`); (d) a channel the user did not install cannot answer, which is
  Claude's own allowlist rule. Does **not** fit as "Tervin relays through Anthropic's/Warp's
  cloud" by default. Note Claude's own hook on the relay: "Anyone who can reply through the
  channel can approve or deny" — Tervin should refuse `allow` from a relay for any rule the
  built-in classifier marks destructive (006 edge case already says a rule may not loosen a
  built-in deny).
- **Write**: 015 US2 gains "answer a gate request through a named channel"; the design's
  Agents inbox row is the slot; test: a fake channel answers `deny`, the command never runs,
  the Ledger names the channel.

### G3. Scheduled and event-triggered launches with a fails-closed gate (P2)
- **Ships**: Claude cloud scheduled tasks (Schedule / API / GitHub triggers), Warp Oz
  schedules, Devin automations with preflight scripts, Emdash scheduled automations, Cursor
  cloud-agent hooks, Jules scheduled tasks (secondary).
- **Specs**: `routine 0`, `cron 0`, `webhook 0`; `schedul` only as 014's refusal to poll MCP;
  012 US4 is the nearest ("when a Task enters X, do Y" with a loop guard), board-state only.
- **Fit**: fits. A trigger is data (a `.tervin/` member or Tervin config), the launch still
  composes a `LaunchConfig` and passes Rules, and nothing leaves. The honest constraints: a
  run that did not start is drawn "scheduled, not started" with the reason; an unattended run
  cannot be approved by a timer, so each gate needs the design's deadline kinds (016 item 15,
  Unattended runs panel item 7) and a fails-closed default; a GitHub-event trigger is inbound
  only through 015's connector and is observed polling, never a public webhook Tervin opens.
  Devin's "preflight script that can skip the run" is the right shape for Tervin: a
  `.tervin/` workflow step whose exit code gates the launch, drawn as that step's.
- **Write**: 012 US4 extended to time and event triggers (nightly `node scripts/warden.mjs`,
  "on PR opened: review-voice"), bound to 016 item 7; FR: a trigger never answers a gate.

### G4. Arena / best-of-N: the same Task on N hosts or models, each in its own worktree, compared on observed evidence (P2)
- **Ships**: Cursor `/best-of-n` (per-model worktrees, compare), Devin parallel sessions,
  Factory worker/validator, the owner's own `pstack:arena` skill (in this session's skill list).
- **Specs**: `best-of 0`, `compare 0`. 012 maker-checker is sequential roles; 002 routes to one
  agent per launch and FR-004 forbids a second host *after failure*, which is a different case.
- **Fit**: fits and is a natural reading of goal item 3's gates. Each candidate is a Thread in
  its own worktree with its own observed tests, Warden/review-voice results and cost; the
  comparison panel draws per-candidate evidence and the user's verdict picks one; no "winner
  score" unless a named judge (Codex adversarial review, review-voice) produced it and is
  drawn as that tool's. The launch sheet must show N× cost before launch (011's "where
  reported" rule). Routing (002) still explains each of the N launches.
- **Write**: 012 US6 "Arena launch" (or a new spec): `launch_arena` composing N
  `LaunchConfig`s; 013 Review compares N diffs (its diff tooling is the dependency); graph
  (010) draws N sibling nodes under one Task. Test: three fake hosts, three worktrees, one
  verdict, two worktrees discarded with the Ledger saying why.

### G5. Steering mid-turn, per host, declared honestly (P2)
- **Ships**: Codex `turn/steer`; Claude Remote Control and queued messages; ACP v2 `state_update`
  gives turn boundaries (see §3) which is what Zed lacks today for external agents.
- **Specs**: `steer 0`. 003 names `turn/*` for Muse only in passing. `docs/AGENTS.md:389`
  states the ACP v1 refusal.
- **Fit**: fits as a capability per host: `Supported` only where a steer was observed to land
  mid-turn; otherwise drawn "queued for next turn" (which is also honest). Never a control that
  looks like steering and queues.
- **Write**: a `steer` row in `Capabilities` walked by `capability_surface.rs`; 003 (Muse),
  G1 (Codex), ACP (v2) each declare it from observation; the composer draws the sentence.

### G6. Evidence artifacts on the card: screenshots, browser recordings, CTRF attachments (P2)
- **Ships**: Antigravity Artifacts ("screenshots, and browser recordings"), cmux browser pane
  with a scriptable API, Warden's own webdriver engine (019 Context names it), Devin browser.
- **Specs**: `artifact 0`, `browser 0`; `screenshot` only in 019's refusal sentence about
  `warden agent`. Goal item 3 wants "every step on the card ... with the observer named".
- **Fit**: fits the honesty rule well, because an image taken by Warden's engine at a time is
  an observation with its producer; fits consent if stored locally under the Run and attached
  to a PR only through 013 US4's "Sends to github.com" sheet. Does not fit as an agent-taken
  screenshot sent to a model (019 US4 already gates that).
- **Write**: 019 US2 gate card carries Warden's attachments (CTRF `attachments`) per test;
  013 US4 offers them in the PR body behind the sheet; 011 Insights never counts them as
  coverage.

### G7. Host-native fences drawn beside Tervin's, and Tervin as the worktree provider for Claude (P2)
- **Ships**: Claude `--worktree` four isolation checks (edits, cwd, git redirects, command
  shape) and `permissions.blockWritesOutsideWorkingDirectories`; `WorktreeCreate`/
  `WorktreeRemove` hooks that replace git; Codex `thread/start.sandbox`; Factory `--auto`
  tiers; Muse OS sandbox (003).
- **Specs**: 008 names Tervin's tiers (container, gVisor) and "Muse's own OS sandbox stays
  on"; no spec names Claude's worktree fence or the `WorktreeCreate` hook. 025 Context warns
  about "two worktree managers" for Stint; the same risk exists between Tervin's `git-service`
  worktrees and Claude's `.claude/worktrees/`.
- **Fit**: fits. A host's refusal arrives as a tool error Tervin observes; the Isolation panel
  draws "host-enforced: Claude refused N edits to the main checkout" only from observed
  refusals, `Partial` until seen. `WorktreeCreate` lets Tervin hand Claude the worktree it
  already made, so there is one manager.
- **Write**: 008 gains a "host fences" table per host with what each refuses and a
  `WorktreeCreate`/`WorktreeRemove` hook pair Tervin installs for Tervin-launched Claude
  Threads (same consent as 026 US1's hook path); test: a Claude Thread in a Tervin worktree
  with `blockWritesOutsideWorkingDirectories` on; an edit to the main checkout is refused and
  drawn.

### G8. A host's own team as observed graph nodes, and its task hooks as real gates (P2)
- **Ships**: Claude agent teams (lead, teammates, shared task list, `SendMessage`, split panes
  via `tmux -CC`, `TaskCreated`/`TaskCompleted`/`TeammateIdle` hooks where exit 2 blocks);
  Codex `subAgentThreadSpawn` threads with `parentThreadId`; Codex Guardian review of
  multi-agent calls.
- **Specs**: 012 is Tervin's own deterministic coordinator; 010 FR-002 edges from "handoffs,
  spawned subagents"; 012 edge case says a host that spawns a subagent against policy "is shown
  as observed". Nothing names a host's team, its task list, or the `TaskCompleted` deny.
- **Fit**: fits. `SubagentStart`/`SubagentStop`/`TaskCreated`/`TaskCompleted` are hook events
  (Tervin registers only `PreToolUse` today, `claude/hooks.rs`); an exit-2 `TaskCompleted` is a
  real gate ("Prevent completion and send feedback"), so a Tervin gate on a host task is
  `Supported` after observation, not `observed`. Tervin's `tmux -CC` support is the one way
  Claude's split-pane teams draw in real panes without iTerm2.
- **Write**: 010 node kinds `teammate`, `subagent`, `fork` with their observed edge; 012 edge
  case "host-native teams"; 001 FR-003's gate list gains "host task hooks" as a gate kind.

### G9. Two vetoes, generalised: the host's own classifier beside Tervin Rules (P3)
- **Ships**: Claude auto mode (changelog 2.1.314 "auto mode stopped a turn for lack of a
  safety verdict"; OTel `claude_code.safety_event`), Codex Guardian ("Fresh Guardian approval
  required for escalated retries"), Devin "Blocked prompts show a card explaining why".
- **Specs**: 022 composes circuit-breaker with Rules ("Deny wins on both sides; neither may
  allow"); `Guardian 0`; nothing says how a host's own stop is drawn.
- **Fit**: fits 022's rule exactly; the Ledger row carries the host's verdict as the host's,
  never as Tervin's, and a host "allow" never satisfies a Tervin "ask".
- **Write**: 022 Composition rule generalised to "any arbiter the host reports"; a Ledger
  column for the host's own decision where the host reports one (Claude `PermissionDenied`
  hook, Codex Guardian events); drawn "stopped by Claude auto mode", not "approved".

### G10. Terminal-native attention: OSC 9/99/777 as the pane's own "needs you" (P3)
- **Ships**: cmux rings/badges from OSC 9/99/777 and macOS notifications; Ghostty receives
  Claude Code's notifications; Claude `Notification` hook event.
- **Specs**: `OSC 0`, `attention 0`; 015 US2 is a channel matrix. The tree scans OSC 777
  (`osc.rs:582`) but no notification reader exists.
- **Fit**: fits; a bell is an observation. A bare `claude` or `codex` typed into a pane (not a
  Thread) still emits OSC 9/777 through its notification hook, so this is the only way an
  un-launched agent reaches the rail badge and the dock's alert row (critic-rules R8).
- **Write**: 015 US2 names OSC 9/99/777 and the Claude `Notification` hook as sources for the
  bell; a pane-level indicator in the design's slot; test: `printf '\e]777;notify;t;b\a'` into
  a real PTY lights the pane's badge and nothing else.

### G11. Cross-session transcript search, local only (P3)
- **Ships**: Cursor 3.11 transcript search (secondary), Zed thread import, Amp thread sync.
- **Specs**: 014 indexes project text files; 016 items 1-2 rebuild History; no spec indexes
  Thread transcripts across projects.
- **Fit**: fits (FTS5 is already in 014, nothing leaves); scrollback is sensitive, so per-
  project opt-in and never a corpus an agent can query unless the user adds it (014 US2's
  rule). **Write**: 014 US1 gains "Thread transcripts and Block output, opt-in per project".

### G12. Per-card live cost with an advisory stop, and the N× figure before an arena launch (P3)
- **Ships**: Claude pooled budgets and `/usage`, Codex dollar thread usage, Devin Budgets and
  ACUs per merged PR, Conductor's documented "six times as fast" quota burn (secondary).
- **Specs**: 011 (per day, "where reported"), 016 item 6 (limits "observed and advisory"),
  003 FR-006, 023 "unpriced, never free". The per-Task figure on the card and a pre-launch
  estimate are not named.
- **Fit**: fits only as host-reported numbers; a subscription 5-hour window is Claude's own
  and is not readable from a CLI, so the card says "not reported" for it. **Write**: 011 US4
  adds "cost on the card from `CostSnapshot` deltas, excluded runtimes named"; G4's sheet shows
  N× the last Thread's cost as an estimate labelled as one.

### G13. Devin-style review that returns findings to the Thread that opened the PR (P3)
- **Ships**: Devin Review (Sept 30 2026), Cursor Bugbot (secondary), Claude Code Review and
  `/code-review ultra`, Factory `droid-action`.
- **Specs**: 020 pins review-voice findings to diff lines; 013 US5 merge queue re-runs gates;
  not named: handing a gate's findings back to the implementing Thread as a `send back` with
  the findings as the bundle. **Fit**: fits (012 FR-004 shows the bundle before sending).
  **Write**: 001 US4 verdict `send back` composes a Context Bundle from the failing gate's
  findings; 020 US1 is its first source.

### G14. ACP Registry as the "Add an ACP agent" source (P3)
- **Ships**: ACP Registry (Mar 9 2026); Zed installs Claude, Codex, Devin, Copilot, Gemini
  CLI, OpenCode, Cursor, Pi, Poolside from it; Copilot CLI ACP in public preview (Jan 28 2026,
  https://github.blog/changelog/2026-01-28-acp-support-in-copilot-cli-is-now-in-public-preview/).
- **Specs**: `docs/AGENTS.md:18` has "Settings › Agents › Add an ACP agent"; no spec reads the
  registry. **Fit**: fits as a read (a list the user picks from) if the registry fetch is a
  user action with the URL on screen; never auto-install. **Write**: 009 US3 or 004 US3 gains a
  registry row "read on <date> from <url>".

### Named already, no gap (for the controller's checklist)
- Worktree-per-Task, container and gVisor (008); deterministic routing (002); maker-checker
  across hosts (012); merge queue (013 US5); notifications matrix (015); plan gate (012 US1);
  Agent Plugins 1.0.0 (004); Kiro-style spec artifacts (001, via spec-kit); Factory-style
  worker/validator split (012 US2); traceability (023); Stint read-only (025).

### Does not fit, say so rather than specify it
- **MCP Apps** (`io.modelcontextprotocol/ui`, SEP-1865 Final 2026-01-26): a server-supplied
  UI rendered in the host. It is MCP, but it is foreign markup drawn in-process, which
  `docs/EXTENSIBILITY.md`'s "no in-process plugins" and the design's component vocabulary both
  refuse. Recommend one sentence in EXTENSIBILITY.md declining it, with the text fallback the
  spec itself provides ("the tool behaves as standard tool").
  https://modelcontextprotocol.io/seps/1865-mcp-apps-interactive-user-interfaces-for-mcp
- **Cloud-relayed sessions by default** (Claude Remote Control via Anthropic, Warp Oz, Amp
  Orbs): the transcript leaves the machine. Only as a user-named destination (G2); never the
  default path for a Tervin Thread.
- **A2A 1.0** (Linux Foundation, Apr 2026; AAIF growth stage Aug 2026): no coding-agent host
  in this survey speaks it; Tervin's cross-agent handoff is a consented Context Bundle, which
  is a stronger consent model than an Agent Card. Do not adopt.
  https://www.linuxfoundation.org/press/a2a-protocol-surpasses-150-organizations-lands-in-major-cloud-platforms-and-sees-enterprise-production-use-in-first-year

## 3. Protocols and formats Tervin should speak, with the tree's current position

### ACP (Agent Client Protocol)
- **Tree**: v1 (`acp/protocol.rs:25`), client-hosted `fs/*` and `terminal/*` are what the
  gate covers (`docs/AGENTS.md:639-644`).
- **2026 v1 stabilisations** (official updates page): `session/list` (Feb 18), ACP Registry
  (Mar 9), `session/resume` (Apr 22), `session/close` (Apr 23), `additionalDirectories`
  (Jun 1), message IDs, usage updates and `session/delete` (Jun 5), model config category
  (Jun 24), Rust/TS SDKs 1.0 (Jun 25), `$/cancel_request` (Jun 29), boolean config options
  (Jul 6), elicitation form/URL (Jul 22), programmatic tool call names (Sep 17).
  https://agentclientprotocol.com/updates.md
- **v2 draft (Jul 20 2026)**, breaking: `protocolVersion: 2`; **`fs/*` and `terminal/*`
  client APIs removed** ("v2 adds Agent-owned display terminals, which are not Client
  execution"); `session/request_permission` takes required `title`, `toolCall` moves under
  `subject: {type: "tool_call"}`, new `subject` type `"command"` with absolute `cwd`;
  `cancelled` "can now mean the user dismissed the prompt or policy declined it"; `session/load`
  removed for `session/resume` with `replayFrom`; turn completion as `state_update`
  (`running`, `idle`, `requires_action`), which is the turn boundary steering needs;
  `tool_call` replaced by first `tool_call_update`; diffs as `changes` and `git_patch`;
  `mcpServers` entries require `type`, SSE removed, names unique.
  https://agentclientprotocol.com/protocol/v2/migration
- **Consequence**: under v2 the gate no longer covers filesystem and shell through the client;
  it covers them through `session/request_permission` with a `command` subject. The sentence at
  `docs/AGENTS.md:639` is v1-only. No spec names an ACP version (`ACP 8` hits, none versioned).
  **Write**: 003's sibling or 009: "ACP v2 readiness" — negotiate 1 now, declare 2 only after
  the `command`-subject denial test passes on a real v2 agent; keep `Partial` with the note on
  v1-only agents.

### MCP
- **Tree**: `tervin mcp` speaks `2025-06-18` (`mcp_server.rs:72`).
- **2026-07-28 revision** (official changelog): stateless, no `initialize` handshake (version
  and capabilities in `_meta` per request); `server/discover` MUST be implemented;
  `subscriptions/listen` replaces GET stream and resource subscriptions; **MRTR** replaces
  `elicitation/create`, `sampling/createMessage`, `roots/list` (server returns `resultType:
  "input_required"`, client retries with `inputResponses`); every result carries `resultType`;
  tasks moved to extension `io.modelcontextprotocol/tasks`; Roots, Sampling, Logging
  deprecated; HTTP+SSE deprecated; DCR deprecated for Client ID Metadata Documents; `iss`
  validation (RFC 9207); cache hints `ttlMs`/`cacheScope`; OTel `traceparent` in `_meta`.
  https://modelcontextprotocol.io/specification/2026-07-28/changelog
- **Hosts are mid-migration**: Claude Code "doesn't register a channel server that negotiates
  protocol revision 2026-07-28" on its v2 client runtime (channels doc). Codex 0.166.0 added
  "opt-in protocol discovery ... for local stdio servers".
- **Consequence for 014**: name the revision; add `server/discover` and `resultType:
  "complete"` on the 2025-06-18 server now (cheap, forward-compatible); and note that MRTR is a
  protocol-level consent path: `memory_append` (014 edge case, "the first write verb on
  `tervin mcp`") can return `input_required` so the *user* confirms through the host before
  the write lands, which is the EXTENSIBILITY bar the edge case asks to be argued.

### Agent Plugins 1.0.0
- Root `plugin.json`, `skills/<name>/SKILL.md`, `mcp.json` (stdio, Streamable HTTP, legacy
  SSE); hooks only as a client-namespaced example (`com.example.client/hooks/`), not in the
  standard; TSC from Amazon, Cursor, Microsoft, OpenAI, Vercel; schemas at
  `agent-plugins.org/schemas/1.0.0/`. https://agent-plugins.org/ ,
  https://vercel.com/blog/introducing-agent-plugins . Codex 0.164.0 "App routing for curated
  Agent Plugins". Spec 004's description matches; verified.

### AGENTS.md
- Stewarded by the Agentic AI Foundation (Linux Foundation, formed Dec 9 2025 with MCP, goose,
  AGENTS.md). Nesting is specified: "Agents automatically read the nearest file in the directory
  tree"; "The closest AGENTS.md to the edited file wins; explicit user chat prompts override
  everything." Listed readers: Codex, Jules, Factory, Aider, goose, opencode, Zed, Warp,
  VS Code, Devin, Junie, Amp, Cursor, RooCode, Gemini CLI, Kilo Code, Copilot coding agent,
  Ona, Windsurf, Augment and others; **Claude Code is not on the list**. https://agents.md/ ,
  https://openai.com/index/agentic-ai-foundation/
- **Consequence for 004 US5's NEEDS CLARIFICATION**: AGENTS.md canonical with nested scope is
  the only form every non-Claude host reads natively; CLAUDE.md imports it. `docs/AGENTS.md:525`
  claims Claude Code "hardcodes `CLAUDE.md` / `AGENTS.md` discovery as one mechanism"; that
  claim should be re-observed on the installed `claude` before 004 is planned.

### Codex app-server and Claude hooks (host protocols)
- See G1 for app-server. `codex mcp-server` is gone (Sept 2026); nothing in the tree depends on
  it (grep `mcp-server` in `codex/` finds nothing relevant).
- Claude: 33 hook events; Tervin registers `PreToolUse` only. `PermissionRequest`,
  `PermissionDenied`, `Elicitation`, `SubagentStart/Stop`, `TaskCreated/Completed`,
  `WorktreeCreate/Remove`, `Notification`, `SessionEnd` are each an observation or a gate Tervin
  does not take today (G7, G8, G9, G10). Spec 026 US1's NEEDS CLARIFICATION on hook ordering
  stands: the reference says hooks "run in parallel" and does not define how two `updatedInput`
  rewrites combine; measure as 026 says.
- Claude `/rewind` and spec 017's premise: 017 line 15 says "`/rewind` does not cover what a
  bash command touched". Narrower in fact: Bash changes *to a file Claude already edited* are
  undone; files only Bash touched, and background subagent edits, are not. 017's opening
  (Block-keyed worktree checkpoint on a private ref) still holds for those two classes; reword
  the premise.

## 4. What could not be verified
- `item/commandExecution/requestApproval` / `item/fileChange/requestApproval` names and
  decision values: official app-server page truncated at 100k chars; secondary only (PR #6758,
  2026-05 survey). Verify with `codex app-server generate-json-schema` on the installed 0.163.0
  (spec 004 names that version) before planning G1.
- Claude Code changelog read only 2.1.302-2.1.317 (Oct 16-Nov 3 2026); earlier 2026 dates for
  Routines (Apr 14) and Channels (Mar 19/20) are secondary.
- Warp Oz third-party agent orchestration (May 2026) and `oz agent run-cloud`: secondary.
- Cursor Bugbot figures, 3.11 transcript search, Cloud Agents in 3.5: secondary.
- Conductor, Amp, Jules scheduled tasks, Antigravity 2.0: secondary and partly conflicting.
- Devin `devin acp` permission handling: not on the page.
- Agent Plugins 1.0.0 release date (Aug 6 2026): secondary.
- Whether Claude Code reads a nested `AGENTS.md` natively: not re-observed; `docs/AGENTS.md:525`
  is the tree's claim.
- `cmux notify` exact CLI form: cmux.com did not show it.
- Nothing was run: no CLI `--help`, no measurement, no model call. `Tervin.dc.html` was not
  opened by this researcher; design slots named above are from `critic-rules.md` R8 and the
  specs' own references.
