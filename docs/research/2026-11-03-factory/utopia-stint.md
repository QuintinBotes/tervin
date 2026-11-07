Both repos were read without changing anything. Stint was read from a `--depth 1` clone at `stint-ro` (commit 9a72d30, 2026-11-03) plus `gh api`. None of its code was run.

# (a) Utopia

**Does the fork have its own commits?** Not on main. `compare deeplethe:main...QuintinBotes:main` gives ahead_by 0, behind_by 71. The owner's work is on 20 PR branches in the fork, authored by the owner, sometimes with WaylandYang. `gh pr list -R deeplethe/utopia --author QuintinBotes` shows about 18 merged PRs (#1304–#1378: GitHub/GitLab repo sources, scheduler and intake fixes, OIDC scopes, reasoning-effort retry, identity-merge gate). Two are open: #1392 (`issue-1366-reject-followup`) and #1393 (`tombstone-without-filename`). In short, the owner contributes upstream and uses the fork only to carry PR branches.

**Local copies**
- `~/Projects/utopia` is the upstream clone. Its only remote is `origin` (deeplethe). It also holds stale `remotes/fork/*` refs with no `fork` remote configured, and an untracked `docker-compose.override.yml`. main is at cda3747 (2026-10-11, rc9), so it is stale.
- `~/Projects/utopia-local` is **not a git repo**. It holds `utopia.py`, a Python helper for the local deployment at `http://127.0.0.1:1516`, with these commands: `search`, `mcp` (stdio MCP server), `docsync`, `login`, `setup-ontology`, `setup-docsync`, `llm-proxy`. It also has `ontology/core.ttl` plus per-project TTL and JSON for about 31 projects (including `tervin.ttl`).
- `~/Library/LaunchAgents/local.utopia.docsync.plist` runs `utopia.py docsync` on a schedule. `local.utopia.llm-proxy.plist` also exists.
- `~/Projects/utopia-backups` holds a single 98 MB pg dump from 2026-10-17.
- Running now: `utopia-app-1` (`ghcr.io/deeplethe/utopia:0.1.0-rc9`) and `utopia-db-1` (pgvector pg16).

**What it is.** A self-hosted "enterprise world model": a knowledge base whose graph keeps two timelines, when a fact held and when the system recorded it, and is driven by an ontology. It is one Rust binary (axum) plus Postgres/pgvector, with Tantivy full-text search and a web UI. Apache-2.0, v0.1.0-rc9 (prerelease), about 8.6k stars, schema migrations roll forward only.
- **Ingest:** office files and PDFs; scheduled sync from RSS, GitHub, GitLab, Jira, Notion, WebDAV and S3.
- **Building the graph:** extraction into entities and facts, entity resolution with a review queue, forward-chaining rules, conflict detection.
- **Using it:** chat with citations, an append-only decision ledger. Works with any OpenAI-compatible model endpoint.

**Interfaces**
- **MCP over HTTP, one endpoint per base:** `POST /api/v1/kbs/{kb_id}/mcp`, Bearer `utp_pat_…`. Stateless JSON-RPC, protocol 2025-06-18, no streaming.
  - Tools: `search_chunks`, `get_document`, `find_entities`, `entity_facts` (`at`/`as_of`), `neighbors`, `timeline`, `paths_between`, `changes`, `search_docs`, `remember`.
  - `remember` needs a write token; the facts it extracts wait in Review for a person.
  - Upstream `dev` adds `list_rules`, `rule_matches` and paging. Those are probably not on the running rc9.
  - Reference: `web/src/docs/mcp.md`, `crates/utopia-server/src/api/mcp.rs`.
- **Export (the only read contract upstream promises):** `GET /api/v1/kbs/{id}/export?format=turtle|jsonld`.
- **Ingest:** `POST /api/v1/kbs/{id}/ingest`, `/sources/{id}/ingest` (push) and `/sources/{id}/statements` (structured push). See `web/src/docs/ingest.md`.
- **Events:** SSE at `/api/v1/kbs/{id}/events` and `/alerts/events` (`api/events_routes.rs`).
- **Other:** the rest of `/api/v1` has no stability promise. CLI `utopia backup|restore` (`crates/utopia-cli`, restore is stubbed).
- **Local wrapper:** `utopia.py mcp` serves stdio tools `search_all_projects` (fans out across every base and re-ranks with Ollama bge-m3) and `project_tool`. It lists bases through `docker exec utopia-db-1 psql`, because the REST API has no token-authenticated way to list bases. That makes it fragile.

**Host support**
- Any client that can do HTTP MCP with headers can use the per-base endpoint. For Claude Code that means `--transport http`.
- The stdio wrapper works for Claude Code, Codex, Muse and Tervin's ACP agents.
- I did not verify Codex's or Muse's support for HTTP MCP.
- I found no registration of Utopia in `~/.claude.json` or `~/.codex/config.toml`.

**Integration contract for Tervin, with no Utopia changes**
- MCP: list the stdio wrapper or the HTTP endpoint in Tervin's `mcp.json` (`crates/agent-runtime/src/mcp.rs`, ACP agents only). Claude Code and Codex users register it in their own config, since Tervin deliberately does not forward servers.
- Reads: RDF export for anything durable. `structuredContent` (stable field names, UUIDs) for agent-facing reads.

**Where it would surface in Tervin**
- A knowledge panel or Block showing cited passages (`document_id`, filename, seq).
- Spec authoring: `changes` and `entity_facts` for "what changed / what held then".
- `model.rs` says the `knowledge_chunks`, `knowledge_vectors` and `memory_notes` tables are deferred to phase 8. Utopia overlaps directly with that plan.

**Conflicts with Tervin's rules**
- docsync already pushes markdown from every repo in `~/Projects`, Tervin's included, into the local Utopia without anyone attaching it per file. It skips agent notes and redacts passwords in URLs, but it is a standing pipeline.
- Whether that content leaves the machine depends on the instance's model endpoints (Administration → Models). I could not verify them. The llm-proxy to Ollama suggests local.
- Utopia returns no search scores. The scores `utopia.py` prints are its own bge-m3 cosine values and must not be shown as Utopia's.
- `remember` matches Tervin's honesty rule: per Utopia's own docs, say "recorded, awaiting confirmation", never "added".

# (b) Stint

**What it is.** A local control plane where the Task is the unit of work, not the chat. Each task is a folder in the repo, and each run gets its own git worktree. The daemon runs the tests itself. Every run ending produces a packet of a few hundred tokens that the next agent continues from. Only a person merges.
- **Stack:** Bun 1.3.14 with a Hono daemon on 127.0.0.1, a Vite/React web app, Zod schemas published as JSON Schema. MIT.
- **Maturity:** a hackathon build (Meta hackathon, 26 Oct–4 Nov). Created 2026-10-26, v0.1.0 released 2026-11-02. About 451 commits, 245 `*.test.ts` files, CI green on main, 1 star, 8 open issues. The demo replay is hand-written, and the README says so.

**Capabilities and interfaces**
- **CLI** (`packages/cli/src/main.ts`): `up, init, new, list, assign, run, stop, watch, verify, review, packet, hand, approve, reject, changes, show, export, goal, draft, sharpen, answer, proofs, limits, costs, metrics, graph, skills, scenario, mcp, hook, bench, otel, report, outcome, eval, intake, doctor, keys, demo`.
- **HTTP** (`packages/daemon/src/routes/`, `app.ts`): about 100 routes under `/api/...`, including `tasks/:id/{events,diff,handoffs,verification,approve,hand,runs/:run/stop}`, `goals`, `skills`, `graph`, `intake`.
  - GETs need no token. Mutations need `Bearer` + the token in `.stint/cache/daemon.json` `{port, token, pid}`.
  - Inside a run, a `STINT_RUN_TOKEN` is scoped to that run.
  - SSE: `/api/stream`, `/api/tasks/:id/stream`.
- **MCP:** `stint mcp` on stdio with 15 tools (`stint_status`, `stint_task`, `stint_new_task`, `stint_packet`, `stint_similar`, `stint_constraints`, `stint_files_together`, `stint_decide`, `stint_hand`, `stint_autopilot`, `stint_verify`, `stint_stop`, three goal tools). Approve, reject and merge are not tools. See `docs/mcp.md`.
- **Files:** `.stint/config.json`, `.stint/tasks/<T-id>-<slug>/{task.json,plan.json}`, a hash-chained per-task `events.jsonl` with 60+ event types (`packages/core/src/schemas/event.ts`), `decisions.md`, `.stint/goals/G-n.json`, `.stint/worktrees/<task>-<run>`, skills in `.agents/skills/<id>/SKILL.md`.
- **Schemas:** `packages/core/schemas/*.schema.json`. The packet format is `stint.handoff/1`, under 600 estimated tokens (`docs/packet.md`).
- **Other:** OTLP/HTTP trace export (`docs/otel.md`), an optional egress proxy and sandbox (`docs/sandbox.md`), GitHub/Linear intake.

**Host support**
| Host | How Stint drives it | Hooks / MCP / skills |
|---|---|---|
| Muse Code | The default implementer, via `muse exec` | Plugin at `packages/adapters/muse-code/plugin` with PreCompact, SubagentStop and PreToolUse hooks plus stdio MCP; reads `.agents/skills` |
| Claude Code | Preset, off by default: `claude -p --output-format stream-json …`, resumes with `--resume` | `stint mcp install claude`; skills mirrored to `.claude/skills/`; I found no Claude hooks |
| Codex | Preset, off by default: `codex exec --json --sandbox workspace-write -` | `stint mcp install codex` writes `~/.codex/config.toml` |
| Others | ACP presets (goose, opencode, gemini) and a generic CLI adapter | — |

**Task model compared with Tervin's**
| | Stint (`packages/core/src/schemas/task.ts`) | Tervin (`crates/tervin-work/src/{model,status}.rs`) |
|---|---|---|
| Identity | `T-0001` + slug, per repo | uuid + key `TERV-1`, scoped by `project_root` |
| Storage | JSON in the repo; the daemon is the only writer | One SQLite file for the whole machine; Spec text in `.tervin/specs/*.md` |
| Statuses | 10: planned, building, verifying, reviewing, in_review, awaiting_approval, approved, rejected, done, abandoned | Forge's 8: backlog, ready, ready_for_agent, in_progress, in_review, blocked, done, cancelled |
| Acceptance | `acceptance[]` + `proofs` (test/scenario/check/human/visual); the daemon runs `testCommand`/`checks` | `Criterion` rows with an observed `met_at` |
| Above the task | Goal (outcome + criteria, split into dependent tasks) | Spec (a reviewed document gating Tasks) |
| Moves | Event log | `TaskTransition` + `MoveActor` |
| Gate | approve merges (with `Stint-Task` trailers) / changes / reject | Verdict: approve / send_back / reject |
| Hand-off | `stint.handoff/1` packet | Context Bundle (`crates/agent-runtime/src/handoff.rs`) |
| Execution | Run in a worktree on `stint/T-n`, with budgets, limits, routes per role | Thread + worktree + port |

The status mapping is lossy:
- Tervin has no verifying or reviewing status.
- Stint has no `blocked`; it uses `limit.reached` or `pendingAsk` instead.
- Stint's `approved` comes before the merge; Tervin's `done` is the merge.

The real conflicts are duplicates: two sources of truth for the same unit of work, two worktree managers, two merge gates, two hand-off formats. Mirroring one into the other would make Tervin a second writer of Stint's work. The safe contract is a read-only projection: GET routes, SSE and the JSON Schemas. Show Stint tasks as foreign, linked cards. Offer "continue from this Stint packet" as a source for a Context Bundle. Any mutation goes through the daemon token, only on an explicit action by the user.

**Conflicts with Tervin's rules**
- With keys set, Stint's default planner, drafts and continuer go first to hosted Meta API, Fireworks, Baseten or Modal, sending task, plan and diff context. Review defaults to local Ollama. So Tervin must never start `stint run` or autopilot on its own.
- `stint mcp install` edits the user's Claude and Codex config. Tervin should not run it for them; its own `mcp.rs` already refuses silent server injection.
- Stint's "green" is observed by Stint (`runBy: "daemon"`), not by Tervin. Attribute it to Stint, never show it as Tervin's own observation.
- Packet token counts are estimates (characters / 3.6). Replay data is hand-written and must not be presented as real runs.

**What I could not verify**
- Codex and Muse support for HTTP MCP.
- Whether Muse Code speaks ACP. Tervin's `agent-runtime` has no Muse adapter.
- Whether a Utopia PAT works on the SSE events route.
- The running Utopia's model endpoints.
- The exact path of Stint's per-task `events.jsonl` (it is under `requireCachedDir`).

I ran nothing from either repo. Source files were opened only where cited above.
