## Forge research report (read-only; nothing in either repo was modified)

### 1. What Forge is, and how mature
- **What it is:** a self-hosted, Postgres-backed server that turns a spec into agent work. It has a spec engine, a LangGraph agent loop running in sandboxes, hybrid RAG, a board and approvals (~/Projects/forge/README.md:3-23).
- **Stack:** Python 3.14, FastAPI, Pydantic v2, SQLAlchemy/Alembic, LangGraph, Celery+Redis, Temporal, pgvector, MinIO, Caddy. The web UI is Next.js 16 / React 19 (~/Projects/forge/README.md:123-130).
- **Layout:** `apps/{api,worker,mcp-gateway,cli-bridge,web}` plus 20 packages under `~/Projects/forge/packages/`. The map is in ~/Projects/forge/docs/architecture.md:41-74.
- **Tests:** 471 `test_*.py` files with about 4,135 Python test functions, plus 98 web test files. The README claims about 3,700 tests (README.md:38).
- **CI:** 13 jobs in ~/Projects/forge/.github/workflows/ci.yml (python, realeval, integration-github, mcp, slack, web, security, compose, build, load-smoke, commitlint, readiness…), plus security.yml, codeql.yml, release.yml and helm-chart.yml.
  - The last CI run on `main` (2026-10-05, commit fef937c, a vitest bump) **failed** in the `security`, `build` and `web` jobs. I got this from `gh run list` / `gh run view`.
  - There are 10+ open Dependabot PRs.
- **Activity:** 168 commits, 2026-07-10 to 2026-10-05.
  - The local branch `software-factory-programme` is 27 commits ahead of `main`. Those commits are the local-CLI provider work.
  - Commit authors: "Forge Swarm" 82, Quintin Botes 56, dependabot 30.
- **Version and status:** version 0.1.0, labelled "pre-1.0, not production-ready" (README.md:7).
  - ~/Projects/forge/RELEASE_READINESS.md reports the Beta bar as **NOT MET**: 6/10 gates are SKIPPED_NO_CREDS (DB, model, RAG, GitHub, MCP, Slack). That file dates from 2026-07-21, so it is stale.

### 2. Capabilities
API prefix is empty by default (`apps/api/forge_api/settings.py:128`).

| Capability | Modules | Data model | How it is exposed |
|---|---|---|---|
| **Spec engine** | `~/Projects/forge/packages/spec-engine/forge_spec/` (engine.py, gates.py, traceability.py, dashboard.py, markdown.py) | One folder per spec: `manifest.yaml`, spec.md, clarify.md, plan.md, tasks.md/yaml, validation.md, decisions.md, constitution (manifest.py:19-29). `SpecManifest` holds requirements R*, acceptance criteria A* (with req_refs), constraints, ADRs, open questions. There are 8 `SpecStatus` values (`packages/contracts/forge_contracts/enums.py:125-140`). Tasks can only be generated after approval (gates.py:35). | `/spec/specs…`: clarify/plan/approve/reject/request-changes/tasks/versions/diff, `/spec/draft`, `/spec/import` (`apps/api/forge_api/routers/spec.py`). CRDT co-editing at `/ws/spec/{id}` (routers/realtime.py). Web `specs` screen. |
| **Workflow engine** | `packages/workflow-engine/forge_workflow/` (Postgres FSM, YAML DSL, Temporal, visual editor) | The run is a state machine; definitions live in `~/Projects/forge/examples/workflows/*.yaml`. | `/workflow/runs`, `/runs/{id}/transition`, `/runs/{id}/red-team`. CLI `forge-cli temporal bootstrap\|replay` (apps/api/forge_api/cli.py:214). |
| **Coordinator / multi-agent** | `~/Projects/forge/packages/multi-agent-coordinator/forge_coordinator/` | A deterministic supervisor that makes no LLM calls (`__init__.py:3`). It picks one of 5 patterns: orchestrator_worker, sequential_pipeline, fan_out_fan_in, maker_checker, dynamic_handoff (`contracts/forge_contracts/coordinator.py:56-63`). Each role's tools are `ROLE_TOOLS` ∩ task ∩ skill, and are never widened (coordinator.py:69-79; selector.py). Each subagent gets its own worktree (workspace.py). The merge is all-or-nothing and conflicts go to a human (merger.py:1-7). The red-team adversary must use a *different provider* (red_team.py:75). | Reached through agent/workflow runs, gated by `MULTI_AGENT_ENABLED`. There is no dedicated route. |
| **Agent runtime** | `~/Projects/forge/packages/agent-runtime/forge_agent/` (graph.py on LangGraph, runtime.py, tools.py, context.py, replay/) | Forge runs **its own** tool loop (read_file/write_file/list_dir…) through a policy gate. The system prompt combines objective, skill directives, acceptance criteria, retrieved knowledge and AGENTS.md (context.py:1-8). | `/agent/runs`, `/runs/{id}/replay`, `/runs/{id}/fork` (routers/agent.py). CLIs `forge-replay` and `forge-verify` (apps/api/pyproject.toml:61-67). Web `runs` screen. |
| **Sandboxing** | `forge_agent/sandbox/` (worktree.py, container.py, gvisor.py, microvm.py, selection.py) | Four tiers: worktree < container < gVisor < microVM (Kata+Firecracker). A policy may only strengthen the tier, never weaken it (selection.py:1-7). Containers run non-root with cap_drop ALL, read-only rootfs, `network=none`, and go through docker-socket-proxy (container.py:1-13). | `FORGE_SANDBOX_KIND` setting and the policy `sandbox` block. Images are in `~/Projects/forge/deploy/sandbox/`. |
| **Knowledge / RAG** | `~/Projects/forge/packages/knowledge-core/forge_knowledge/` | Retrieval chunks in pgvector plus Postgres full-text search, fused with RRF k=60 (fusion.py), then reranked by Jina/Cohere (reranker.py). Chunking uses tree-sitter. Repos sync fully or incrementally from git (sync.py). MCP resources are indexed with a ledger (mcp_indexer.py). Embedders: deterministic hashing, HTTP OpenAI-compatible, or local sentence-transformers (embeddings.py). | `/knowledge/search\|index\|sync` (routers/knowledge.py:193-216). Celery beat runs MCP polling (apps/worker/forge_worker/beat.py:110). |
| **Board** | `~/Projects/forge/packages/board-core/forge_board/` | Epic/Task/Sprint/Milestone/Incident, a dependency graph with cycle detection, automations (trigger/condition/action YAML), velocity/burndown, capacity, postmortems. TaskStatus has 8 states (enums.py:101-108). | `/board/tasks…`, `/epics`, `/sprints`, `/milestones`, `/incidents` (routers/board.py). WebSocket `/ws`. Web `board`, `sprints`, `incidents` screens. CLI `forge-cli sprint`. |
| **Approvals** | `~/Projects/forge/packages/approval-sdk/forge_approval/` | 6 gate types: spec, plan, pr, deploy, incident_remediation, policy_override (the last needs admin) (authorizer.py:76-83). Supports quorum, CODEOWNERS, delegation and SLA escalation. `ApprovalContext` has 9 sections (models.py:82-96). The agent-runner role can never resolve a gate (authorizer.py:85). | `/approvals`, `/{id}/context`, `/{id}/decision` (routers/approvals.py). Web `approvals` inbox. |
| **Policy** | `~/Projects/forge/packages/policy-sdk/forge_policy/` | `.forge/policy.yaml`, default deny, evaluated in a fixed precedence order (evaluator.py:1-21). Examples in `~/Projects/forge/examples/policies/`. | `/policy`. CLI `forge-cli policy simulate\|test`. |
| **Connectors** | `~/Projects/forge/packages/integration-sdk/forge_integrations/` (github.py, slack.py, `pm/` with Jira/Linear/Asana/Monday/GitHub Projects/ClickUp/Trello/GitLab/generic, `alerts/` with Datadog/Grafana/PagerDuty/Sentry). MCP: `packages/mcp-sdk/forge_mcp/` and `apps/mcp-gateway/` | MCP connections are read-only by default, scoped by namespace and bound with RFC 8707 tokens. Write tools require approval (forge_mcp/approval.py, security.py). | `/integration`, `/integrations/pm`, `/integrations/alerts`, `/mcp/connections…`. Web `settings` screen. |
| **Identity** | `~/Projects/forge/packages/auth-sdk/forge_auth/`, `packages/authz-sdk/forge_authz/`, `apps/api/forge_api/sso/` | Peppered API keys and agent tokens with a TTL. An envelope vault (a KEK wraps one DEK per workspace) holds secrets and BYOK keys. Also SAML, OIDC, SCIM and multi-team RBAC. | `/auth`, `/auth/saml`, `/auth/oidc`, `/scim/v2`, `/workspaces/{id}` routes, teams. |
| **Other** | Trust layer: DSSE/in-toto attestations (`contracts/forge_contracts/attestation.py`), replay cassettes (`forge_agent/replay/cassette.py`), self-eval (`packages/evaluation/forge_eval/sweval`). Model routing by complexity tier (`packages/orchestration-policy/`). Cost meter (`packages/observability/forge_obs/cost`). Deploy gates (`packages/deploy-core`). Marketplace, leaderboard. | — | Matching routers and web screens. |

### 3. Agent CLIs and providers
- **API providers:** `ProviderName` is `anthropic | openai | local_cli` (`packages/agent-runtime/forge_agent/providers/config.py:30-35`).
  - Anthropic and OpenAI go through their official SDKs.
  - `FORGE_MODEL_BASE_URL` can point the OpenAI client at a gateway (config.py:123; docs/runbooks/live-model.md:69). Using that for a local OpenAI-compatible server is untested and undocumented.
- **Local CLIs:** only `claude` and `codex` are supported (`providers/local_cli/detect.py:13-15`). They are run as **text oracles with every tool turned off**:
  - Claude: `claude --print --output-format json --allowedTools "" --disallowedTools … --permission-mode plan --permission-prompts none --append-system-prompt <sys>`.
  - Codex: `codex exec --json --sandbox read-only [--output-schema f]`.
  - The prompt goes on stdin in both cases (`providers/local_cli/backends.py`).
  - They run as a direct subprocess, or through the loopback HMAC bridge at `~/Projects/forge/apps/cli-bridge/forge_cli_bridge/app.py`.
- **Not supported:** Muse/Meta, Ollama and ACP. A search found no code for them; "gemini" appears only in negative tests.
- **Forge's own caveats:**
  - Tool suppression is configured, but no test checks that it actually holds.
  - Codex has never been run against the real binary (docs/self-hosting/local-cli-provider.md:124-145).
  - I could not confirm that `--permission-prompts` is a real Claude Code flag.

### 4. Plugins, skills, hooks, MCP servers
Forge ships **none** of these:
- No Claude Code or Codex plugin, skill, slash command or hook.
- It has an MCP *client* gateway and a reference MCP server that is explicitly a test double (`~/Projects/forge/packages/mcp-sdk/forge_mcp/reference_server.py`; `deploy/mcp-reference/README.md`: "Not for production").
- The only "slash command" is the Slack `/forge` command (`apps/api/forge_api/routers/integration.py:649`).
- `.claude/settings.local.json` only switches two personal skills off; it is not shipped.
- Forge reads `AGENTS.md` (sandbox/worktree.py).

### 5. Mapping to Tervin

| Forge piece | Tervin phase / crate | How to port | Notes |
|---|---|---|---|
| Spec engine | `tervin-work` (already exists) | **Reimplement in Rust** only the R→A→T traceability check (traceability.py is 89 lines). You may **reuse the manifest field shapes**. | Tervin already copied TaskStatus and its transitions from Forge (~/Projects/tervin/crates/tervin-work/src/status.rs:21-22,108). The status lists differ: Forge has 8 SpecStatus values, Tervin has 5 (draft/clarifying/approved/executing/done). Forge keys a spec by a uuid5 of its key alone (forge_spec/ids.py:43). Tervin ruling R16 rejects exactly that, so Tervin does this better. |
| Coordinator | Phase 6 | **Reimplement** (about 2.9k lines on LangGraph). | Worth copying: the deterministic selector, the never-widened role tools, and the all-or-nothing merge. The red-team gate *requires* sending the diff to a second vendor, which conflicts with Tervin's "never send what the user did not attach" rule; it would need to be opt-in. |
| Agent loop | — | **Do not port.** | Forge's model is the opposite of Tervin's: Forge's own loop calls tools and treats Claude/Codex as tool-less oracles, while Tervin drives them as full agents with hooks and ACP. Tervin's adapters are more complete here. |
| Sandbox | Phase 4 | **Reimplement in Rust.** **Reuse the files** in `deploy/sandbox/*.Dockerfile` and squid.conf, and the hardening recipe and strengthen-only ordering. | Tervin's `Isolation` has no microVM tier. Forge's gVisor and Firecracker tiers only run in a CI job that needs virtualization; I did not see them pass. Under Tervin's "no capability claimed unless observed" rule, do not claim them. |
| Model routing / cost | Phase 4 providers/models; Phase 5 insights | **Reimplement** (small). | Automatic routing to models the user did not choose needs consent. Forge records local-CLI runs as "unpriced, never free", which matches Tervin's honesty rule. |
| Knowledge / RAG | Phase 8 | **Reimplement** on SQLite (FTS5 plus a vector extension). RRF is 56 lines. | Conflicts with Tervin's data rule: Forge syncs the whole repo before a run (`forge_workflow/default_workflow.py:70` precondition `knowledge_synced`), automatically adds retrieved chunks to prompts (context.py), sends text to HTTP embedders/rerankers, and polls MCP on a schedule. Only the local sentence-transformers embedder fits Tervin's rules. |
| Board extras | `tervin-work` | Reimplement only the dependency graph. | Sprints, epics, velocity and automations look out of scope for a terminal. |
| Approvals / policy | `rules-engine` and gates | **Reimplement selectively** (CODEOWNERS, quorum). | Tervin already does risk classification and Forge does not: Forge's own roadmap says zero files implement it, and its risk spine is design-only (docs/superpowers/specs/2026-09-19-software-factory-programme.md, risk-classification-spine-design.md:4). Forge's policy evaluator returns ALLOW. If that logic is ever wired into a Claude Code hook, ALLOW must become `defer`, matching Tervin's hooks (`crates/agent-runtime/src/claude/hooks.rs:337`). |
| PM, Slack, GitHub App, alert connectors; SSO/SCIM/RBAC; vault | Phase 8 connectors/identity | **Call Forge as a service** only if Tervin gets a team server; otherwise skip. Reuse only the BYOK keychain idea locally. | The live tests for these never ran (no credentials). |
| MCP gateway rules | Phase 8 (`crates/agent-runtime/src/mcp.rs`) | **Reuse the protocol rules** (read-only by default, namespaces, RFC 8707, approval for writes). | — |
| Attestations; replay cassettes | Phase 7 review / ledger; Phase 5 timeline | **Reuse the formats.** DSSE/in-toto are open standards; cassettes are JSON. | — |
| Deploy gates, evaluation/leaderboard, marketplace | none | Skip. | — |

**The v3 spec's API sketch does not match Forge's real routes.** The spec says "Thread … bridged" to a Forge run (tervin-v3-source-spec.md:175-191). Forge actually has:
- `/agent/runs`, not `/api/runs`;
- no SSE run-event stream (the only streaming route is the audit export);
- approvals via `/approvals/{id}/decision`, not `/approve` and `/deny`;
- no `GET /board` that returns columns;
- no route to resolve an open question.

On top of that, "call Forge as a service" means running Postgres, Redis, MinIO, Celery and Caddy next to a desktop app.

### 6. License
- Forge is **Apache-2.0** (~/Projects/forge/LICENSE; pyproject.toml:7) and has no NOTICE file.
- Tervin is **MIT** (~/Projects/tervin/Cargo.toml:21).
- Copying Forge code into Tervin keeps Apache attribution obligations; reimplementing from the design does not. Commits are all from Quintin Botes, the "Forge Swarm" identity on the same email, and dependabot. Whether the owner can simply relicense is a legal question I did not settle.

### Not verified
- I ran no tests and no stack.
- Not checked live: that the CLI flags really work, that gVisor/Firecracker run, that local OpenAI-compatible endpoints work, and whether the main branch's 3 failing CI jobs are real breakage or just the dependency bump.
- I read headers and key functions, not every module, so line-level behaviour beyond what is cited is unchecked.
