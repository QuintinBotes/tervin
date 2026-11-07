# Feature Specification: Knowledge and memory

**Feature Branch**: `014-knowledge-memory` | **Created**: 2026-11-03 | **Status**: Draft
**Input**: v3 spec section 9 Knowledge (`docs/superpowers/specs/2026-09-01-tervin-v3-glow-design.md:300-304`) and its two section 13 measurements (`:393-394`); phase 8 lines `docs/superpowers/TODO.md:347-349`; the Forge knowledge-core research (`docs/research/2026-11-03-factory/forge.md:27,67`); the design's Overview Knowledge section. Utopia is spec 024 and is optional here (its FR-002).

## Context

Every fact is true of the tree at `f4d0a10` and names where it was read.

- `file-index` is two modules, `lib.rs` and `fuzzy.rs`: a gitignore-aware bounded walk (`crates/file-index/src/lib.rs:7-20`) capped at `MAX_ENTRIES` 200,000, `MAX_DEPTH` 24 and `WALK_BUDGET` 20 s (`:56-65`), handing out an immutable `Snapshot { root, entries, truncated, duration_ms }` (`:80-87`). It reads no file content and holds no SQLite; `fts`, `chunk` and `embed` have zero hits in the crate, and `Cargo.toml:8-15` lists `ignore` and `dirs`, no `rusqlite`. `criterion 0.8.2` is already a dev-dependency with one bench (`:17-23`).
- SQLite is `rusqlite 0.40.1` with `bundled` in `block-engine` and `tervin-work` (`crates/block-engine/Cargo.toml:19`, `crates/tervin-work/Cargo.toml:23`). The bundled build is `libsqlite3-sys 0.38.2` (`Cargo.lock:2537`), whose `build.rs:159` passes `-DSQLITE_ENABLE_FTS5`: FTS5 is compiled in today. No `sqlite-vec` appears in any manifest.
- Two databases, one `user_version` each: `workspace.sqlite3` and `board.sqlite3` (`crates/tervin-core/src/paths.rs:24-45`); `:36-42` is the argument for one file per migrating crate. `tervin-work` is at schema 5 (`crates/tervin-work/src/store.rs:53`), `block-engine` at 2 (`crates/block-engine/src/store.rs:39`).
- Six phase-8 tables are deliberately absent, `knowledge_chunks`, `knowledge_vectors` and `memory_notes` among them (`docs/ARCHITECTURE.md:399-401`, `crates/tervin-work/src/model.rs:10`, `store.rs:17`, `TODO.md:187`): "a table with no reader looks like a feature that exists".
- The local model adapter speaks `GET /v1/models` and `POST /v1/chat/completions` (`crates/agent-runtime/src/local/mod.rs:3-4`); `/v1/embeddings` has zero hits in `crates` and `ui/src`. An endpoint is `LocalEndpoint { runtime_id, display_name, base_url, install_hint }` (`:58-87`), the built-ins are loopback (`known_local_endpoints`, `:120-130`; `SECURITY.md:131`: every address probed unasked is `127.0.0.1`).
- Every outbound construct in `crates/*/src` must be a `Site { path, constructs, reaches, carries }` in `OUTBOUND` (`crates/tervin-app/tests/nothing_leaves_this_machine.rs:35-41,139-147,168`); the local adapter's entry is at `:170`. `SECURITY.md:109-112` makes the same promise "for local endpoints too".
- `tervin mcp` (`crates/tervin-app/src/cli.rs:70,358-363`) is a separate process: `main.rs:65` runs `mcp_server::run_subcommand`, which opens `workspace_db()` itself (`crates/tervin-app/src/mcp_server.rs:436`). It speaks `2025-06-18` (`:72`), is off unless `mcp.server_enabled` is `"on"` (`:75,316-321`; the switch is `McpServer` in `ui/src/surfaces/settings/agents.tsx:610-680`, its hint at `ui/src/lib/strings.ts:1835-1836`, held by `settings.mcpserver.dom.test.tsx`), serves exactly `tervin_recent_runs` and `tervin_verify_ledger` (`:96-134`, asserted at `:558`), caps answers at `MOST_ROWS` 100 (`:82-89`), and records every call as `Actor::External { tool: "mcp" }` with `Gate::Ungated` because "a read is not an action" (`:273-313`). Its header argues the four conditions of `docs/EXTENSIBILITY.md:110-125` and says a gated action over MCP "is a separate argument" to be made "one verb at a time" (`mcp_server.rs:26-33`, `EXTENSIBILITY.md:123-129`).
- The one gated external surface, `tervin ctl`, resolves a `RequireApproval` as a denial because its caller is a script that will not wait (`crates/tervin-app/src/ctl.rs:152-160,966-977`), and its socket exists only while External control is on (`docs/AGENTS.md:662-664`). `ActionKind` is `Command, FileWrite, FileDelete, ToolCall, NetworkRequest` (`crates/rules-engine/src/policy.rs:402-408`). The Rules engine lives in the window process; nothing lets a second process raise a sheet in it.
- The board launch already tells the agent a notes path: `launch_prompt` writes `Notes file path: .tervin/memory/<project>.md` (`crates/tervin-app/src/work.rs:3726-3729,3768-3781`), and `docs/ARCHITECTURE.md:357-358` says that is "not a claim that this file exists or has been attached". Nothing writes it.
- `block-engine` reads `.tervin/` and never writes it: `no_route_here_writes_or_runs_anything` (`crates/block-engine/src/workspace_dir.rs:1785`); `Member` is `Workflow, Notebook, SavedCommands, Layout, Triggers` (`:128-134`). The one writer of a `.tervin/` file is `spec_save` in `tervin-app` (`work.rs:992`), on a press: "Tervin reads them and writes one only when you press Save" (`ui/src/surfaces/specs/useSpecs.ts:54`).
- Background work has a vocabulary: `TaskKind::{ProjectIndex, HistoryRetention}` (`crates/tervin-core/src/task.rs:44-50`), `TaskProgress { done, unit }` with no total (`:77-97`; `progress_is_a_count_that_no_bar_can_be_drawn_from`, `:146`), `index_project` reporting `files` (`crates/tervin-app/src/tasks.rs:209-236`) over `task://changed` (`:45`). `IndexStatus { root, files, directories, truncated, duration_ms }` is read through `path_index_status` (`ui/src/lib/api.ts:4020-4054`, registered `crates/tervin-app/src/lib.rs:1197`); the rebuild control is in Agents' "What Tervin is doing itself" section (`ui/src/lib/strings.ts:704`, `ui/src/surfaces/agents/useAgents.ts:779-788`); the palette also asks for it (`ui/src/components/CommandPalette.tsx:875-878`).
- No `knowledge_*`, `memory_*` or `fleet_*` command is registered (`lib.rs`, zero hits). Overview is `UnbuiltSurface` (`ui/src/components/UnbuiltSurface.tsx:54-57`); spec 011 draws the Knowledge section first from `IndexStatus` and the `project_index` task and says embedding is this spec's (`specs/011-overview-insights/spec.md:50-54,84`). Spec 010 FR-013 retires `fleet_graph` and names `fleet_status` as this spec's `tervin_fleet_status` (`specs/010-fleet-graph/spec.md:120`); spec 023 routes RRF here (`specs/023-forge/spec.md:19`). The stored Threads are `Store::list_threads`, which `threads_recent` reads (`crates/tervin-app/src/commands.rs:4285-4295`).
- Thread events and Block output are stored: `Store::thread_events(thread_id, limit)` (`crates/block-engine/src/store.rs:1456-1460`), and History already counts output bytes (`ui/src/surfaces/history/useHistory.ts:281-286`).
- Forge (`docs/research/2026-11-03-factory/forge.md:27,67`): pgvector plus Postgres full text fused by RRF at k=60 in a 56-line `fusion.py`, tree-sitter chunks, hosted rerankers, a full repo sync before every run (`default_workflow.py:70`), retrieved chunks added to prompts automatically (`context.py`), MCP polled on a beat (`beat.py:110`). Tervin reimplements the fusion and refuses the other four.
- No Muse adapter exists (`crates/agent-runtime/src/` holds `acp/ claude/ codex/ local/`); spec 003 builds it, spec 027 gates Codex. Where a host reads its MCP servers is `McpConfigKind`: `.mcp.json`, `~/.claude.json`, `.codex/config.toml`, `.gemini/settings.json` (`crates/agent-runtime/src/instructions.rs:377-385`); under ACP Tervin supplies the servers itself (`docs/AGENTS.md:550`).

## Design authority

`docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a`.

- Overview blurb, D:1263: "The fleet at a glance. Every number here was observed."
- Section renderer D:281-283: 1120px box, radius 12; title mono 10.5px uppercase in `titleColor`; optional count chip; optional 28px action button in `actColor`/`actBorder` (D:282); `emptyText` 13px muted (D:283). Section defaults D:1472: no action, no empty. Row parts and defaults D:1277.
- Knowledge section D:1296-1301, `titleColor: var(--vi)`, four rows drawn always:
  1. D:1297 `Files indexed`, meta `8,412`. Slot: `KnowledgeStatus.files`; when `truncated`, sub "The walk stopped at its size or depth cap, so part of the project is not in the index." (the sentence `crates/tervin-app/src/tasks.rs:235` already writes).
  2. D:1298 `Last indexed`, meta `09:41 today`. Slot: `last_indexed` of the newest finished knowledge index; absence `never`.
  3. D:1299 `Embeddings model`, meta `bge-small-en running locally`. Slot: `{model id} at {host:port}, answered {time}` only after a `POST /v1/embeddings` was observed; otherwise meta `none, full-text only` with the `Partial` or `Unsupported` sentence as the sub. Before this spec lands the row reads meta `none`, sub "Tervin indexes paths, not content."
  4. D:1300 `Indexing`, sub `Counting up, no total known yet`, meta `1,204 chunks` in `#22D3EE`. Slot: `TaskProgress` of a running `KnowledgeIndex`; idle form: meta the last run's count, sub "finished {time}". Never a bar (`task.rs:146`).
- Spec 011 draws these four rows first from `IndexStatus` and the `project_index` task (`specs/011-overview-insights/spec.md:84`). This spec moves rows 1, 2 and 4 to `KnowledgeStatus` and the `knowledge_index` task, and row 3 to the embeddings capability, in the same commit that changes 011's row source, so the section never has two writers.
- **Design gap**: D:1296 has no `hasAction` and no `empty`. Two actions, `Reindex` and `Add note`, are composed from the D:282 action slot (28px, 11.5px/500) where the design draws one; a third, `Proposed notes` with a count chip (D:282 chip geometry), is listed for the owner. Nothing is invented beyond that slot.
- Settings › Model providers › Local, D:1430: "LM Studio at 127.0.0.1:1234 answered with 2 models…", pill `Partial`. The embeddings chooser is a control on this row (spec 009 US3 owns the row): **design gap**, no control drawn.
- Settings › Context, D:1453 `.tervin/skills/` "6 skills promoted from past runs. A skill is a note that earned its place by being reused; Tervin never writes one without asking.", meta `6 skills`; D:1454 "What an agent is told". Until US5 lands the slot reads main `.tervin/skills/`, sub "No skills directory in this project. Tervin writes one only from a memory note you promote.", meta `none`.
- Settings › Integrations, D:1468 `MCP connectors`: spec 015's row; `tervin mcp` appears there only as a name read from a config file, never as "connected".

## User Scenarios & Testing

### User Story 1 - Search the project's own text (Priority: P1)

A person or an agent asks in words; Tervin answers with ranked passages, each a path and a whole-line span, from an index built on this machine from the files the bounded walk already found.

**Independent Test**: index a fixture tree of twelve text files and one file with a NUL in its first 8 KiB; a query for a sentence unique to one file returns that file's span first; with no endpoint chosen the status says `fts` and why.

1. **Given** a project with no index, **When** `knowledge_reindex` is pressed, **Then** a `BackgroundTask` of kind `knowledge_index` arrives on `task://changed` counting `chunks`, the binary file is skipped and counted as skipped, and `knowledge_status` reports `files`, `chunks`, `skipped`, `truncated`, `last_indexed` and `embeddings: Unsupported { reason }` naming the Local row.
2. **Given** the index, **When** `knowledge_search("the unique sentence")` runs, **Then** the first `Passage` names that file and the lines holding the sentence, and `mode` is `"fts"` with the reason.
3. **Given** a chosen loopback endpoint that answered `POST /v1/embeddings` once, **When** the same query runs, **Then** `mode` is `"fused"`, every passage carries `fts_rank`, `vec_rank` and the RRF score, and `knowledge_status.embeddings` is `Supported` with the model id and the time.
4. **Given** the endpoint stops answering, **When** a query runs, **Then** the answer is `"fts"` with the endpoint's error as the reason and `embeddings` drops to `Partial { note }`; nothing is retried on a schedule.
5. **Given** a bench of 50,000 chunks, **When** `cargo bench -p file-index` runs, **Then** `docs/PERFORMANCE.md` gains the query-time row and the chunks-per-second row (v3 `:393-394`, `TODO.md:385`).

### User Story 2 - Agents ask, Tervin answers, nothing is pushed (Priority: P1)

An agent calls `tervin_knowledge_search` over `tervin mcp`; passages reach it because it asked and because the user switched passages on, a second switch beside the Ledger's.

**Independent Test**: the `mcp_server.rs` test shape (`converse`, `:507-521`, drives `serve` over in-memory streams; `:530-560,695-704`) for the tool logic, plus one new test that spawns the built `tervin mcp` as a child and speaks JSON-RPC over its real stdin and stdout, which no test does today: `tools/list` names the new tools; a call with the passage switch off answers a sentence and no text; the Ledger row names the verb.

1. **Given** `mcp.server_enabled` on and `knowledge.serve_enabled` off, **When** `tervin_knowledge_search` is called, **Then** the answer is one sentence naming the second switch and carries no passage, and the Ledger row's intent reads `mcp tervin_knowledge_search refused: passages are off`.
2. **Given** both on, **When** called, **Then** at most `MOST_PASSAGES` return (its comment sizes it against a model's context the way `MOST_ROWS` does, `mcp_server.rs:82-89`), the row is `Actor::External { tool: "mcp" }`, `Gate::Ungated`, intent `mcp tervin_knowledge_search q=<first 120 bytes> returned=N`, never a passage.
3. **Given** an agent on Claude Code (`.mcp.json` or `~/.claude.json`), Codex (`.codex/config.toml`) or an ACP agent (servers supplied by Tervin), **When** its config names `tervin mcp`, **Then** the call succeeds over the real host behind `TERVIN_LIVE_*`; Muse is spec 003's and is not claimed here.
4. **Given** `tervin mcp` is started in a directory that is not an indexed project, **When** called, **Then** the answer says "not indexed" and names `knowledge_reindex`.

### User Story 3 - Project memory, proposed by agents and approved by a person (Priority: P2)

`memory_notes` rows render to `.tervin/memory/<project>.md`, the path `launch_prompt` already names. An agent proposes a note through `tervin_memory_append`, the first write verb on `tervin mcp`; a person approves it in the window; only an approved note is rendered. The MCP process cannot raise the window's sheet, so the verb records a proposal and does not wait, which is the one honest shape a second process has.

**Independent Test**: a fake MCP client over a pipe proposes a note; no file exists and `tervin_memory_list` shows it `proposed`; a person's Approve renders the file byte-identical to a render of the rows; Refuse leaves no file and records the refusal.

1. **Given** the server on, **When** an agent calls `tervin_memory_append(text)`, **Then** a row `state: proposed, author_kind: external, author_name: "mcp"` is written to `board.sqlite3`, the answer reads "Proposed. A person decides in Tervin; this call does not wait, and nothing is written to the notes file until then.", and the Ledger row is `Gate::Ungated` with intent `mcp tervin_memory_append proposed <note id>`, because recording a proposal does nothing.
2. **Given** `MOST_PROPOSED` proposals already pending for the project, **When** another arrives, **Then** it is refused with the count and the sentence, and no row is written.
3. **Given** a proposal, **When** a person presses Approve on the Knowledge section's proposed-notes row, **Then** the row becomes `approved` with the person as `decided_by`, the file is rendered into the project root after the row commits (a file write cannot share an SQLite transaction; a failed write leaves the row `approved` and says the file was not written, and the next Approve or launch renders it again), and an `Actor::Human` Ledger row names the write; Refuse records the reason and renders nothing.
4. **Given** approved notes, **When** a Task launches into a worktree, **Then** the render is written into the worktree, `launch_preview` lists the file among the writes, and the prompt line reads `Notes file path: .tervin/memory/<project>.md (N notes)` or `(no notes yet; the file does not exist)`.
5. **Given** notes, **When** `tervin_memory_list` is called, **Then** rows return newest first with `state`, author kind, author name (a self-report, framed as one), time and text, capped at `MOST_ROWS`.
6. A person's `Add note` on the section writes an `approved` row with `author_kind: human` and the person as `decided_by`, and renders, because a press is the consent.

### User Story 4 - Fleet status for an agent that asks (Priority: P3)

`tervin_fleet_status` is this spec's verb (spec 010 FR-013 names it so, `specs/010-fleet-graph/spec.md:120`). It reads the stored Threads through `Store::list_threads`, the rows `threads_recent` reads (`commands.rs:4285-4295`), and answers each with the sentence "as last written; liveness is observed by the window, not by this process". It cannot read 010's `useFleet` selector, which lives in the window and not in the `tervin mcp` process. `tools()` is exhaustive (`mcp_server.rs:91-95`), so the verb is absent until it is built rather than failing.

**Independent Test**: the `converse` shape with two stored Threads, one `running` and one `completed`: `tools/list` names `tervin_fleet_status`; a call returns both, capped at `MOST_ROWS`, each carrying the sentence; the Ledger row is `Actor::External { tool: "mcp" }`, `Gate::Ungated`.

1. **Given** a stored Thread whose window has closed, **When** `tervin_fleet_status` is called, **Then** it is returned in the state last written with the sentence, never as live.
2. **Given** `mcp.server_enabled` off, **When** called, **Then** the answer is `SWITCHED_OFF` (`mcp_server.rs:78-80`) and no row is returned.

### User Story 5 - Promote a note to a skill (Priority: P3)

`.tervin/skills/<name>/SKILL.md` is written from an approved memory note on a press, never otherwise, which is D:1453's own sentence. Until built, the Context row draws the absence sentence above.

**Independent Test**: a temporary project with one approved note: before the press no `.tervin/skills/` exists and the D:1453 row reads the absence sentence; after Promote the file exists with the note's text and the row's meta reads `1 skill`.

1. **Given** an approved note, **When** a person presses Promote and names it, **Then** `.tervin/skills/<name>/SKILL.md` is written and an `Actor::Human` Ledger row names the write.
2. **Given** a `proposed` note, **When** Promote is asked for, **Then** it is refused with "Only an approved note can become a skill." and nothing is written.

### User Story 6 - Transcripts in the index, opt-in per project (Priority: P3)

Thread events and Block output join the index only when the project opts in on the Knowledge section; they are searchable from the window and served over MCP by no verb in this spec (a verb is a permanent promise, `EXTENSIBILITY.md:127-129`).

**Independent Test**: a project with one stored Thread whose events contain a unique sentence: with the opt-in off, `knowledge_search` for it returns nothing; after the opt-in and a reindex it returns a passage naming the Thread; `tervin_knowledge_search` over MCP returns no transcript passage either way.

1. **Given** the opt-in off, **When** a reindex runs, **Then** `Store::thread_events` is not read and the chunk count is unchanged.
2. **Given** the opt-in on, **When** an agent calls `tervin_knowledge_search`, **Then** passages from files return as US2 says and no passage from a transcript is among them.

### Edge cases

- Embedding endpoint off loopback: refused for embeddings unless the user named it on the Local row and consented there; `knowledge_status` says so (Constitution III).
- `sqlite-vec` does not link on a platform: FTS only, `vectors: Unsupported { reason }`, the build stays green.
- A reindex asked while one runs: the newest wins, the rule `FileIndex::rebuild` already keeps (`tasks.rs:205-208`).
- A note carrying a NUL or over `MAX_NOTE_BYTES`: refused before any row, with the reason (the seal's own NUL rule, `TODO.md:186`).
- The project root is gone: `knowledge_status` says "not indexed" and `knowledge_search` returns nothing with that sentence; the file index does the same (`tasks.rs:220-228`).

## Requirements

- **FR-001** `file-index` gains `chunk.rs` (whole-line spans of at most `CHUNK_MAX_LINES`, split at blank lines first; a file is binary when a NUL sits in its first 8 KiB, the symptom `CLAUDE.md`'s sweep looks for with `grep -I`; files over `CHUNK_MAX_FILE_BYTES` are skipped and counted), `fts.rs` (FTS5, `bm25` ranking), `vectors.rs` (`sqlite-vec` statically linked, `vec0`), `fusion.rs` (RRF: score = sum over sources of 1/(60 + rank), k = 60 with the comment naming the paper and Forge's `fusion.py`). Each constant carries its reason. Each module is named in `docs/ARCHITECTURE.md`, and the one-liners at `ARCHITECTURE.md:64` and `CLAUDE.md:186` move in the same commit (`docs.cratemap.test.ts`).
- **FR-002** The index is `knowledge.sqlite3` under `data_dir()` (`paths.rs` gains `knowledge_db()`), owned and migrated by `file-index` with its own `user_version`, keyed by project root; `memory_notes` is `board.sqlite3`'s (`tervin-work`, this spec's own board schema step, the next free `SCHEMA_VERSION` when it lands): `id, project_root, state (proposed | approved | refused), author_kind, author_name, thread_id?, text, created_at, decided_at?, decided_by?`.
- **FR-003** Embeddings go to `POST /v1/embeddings` on one `LocalEndpoint` chosen by the setting `knowledge.embeddings_endpoint` (a `runtime_id`, `local/mod.rs:66`), in a new `crates/agent-runtime/src/local/embeddings.rs` with its own `Site` in `OUTBOUND` (reaches: the endpoint you chose; carries: chunk text of files under the project you indexed, and the query text) and a row in `SECURITY.md:131`'s table. `embeddings` and `vectors` are `CapabilityLevel` (`crates/tervin-core/src/capability.rs:57-68`): `Supported` after a response was observed, `Partial { note }` until, `Unsupported { reason }` naming what to do. A test walks both the way `every_capability_a_runtime_declares_absent_says_why` walks adapters (`crates/tervin-app/tests/capability_surface.rs:689`).
- **FR-004** IPC: `knowledge_status`, `knowledge_reindex`, `knowledge_search`, `memory_list`, `memory_append`, `memory_decide`, each with an `invoke()` caller (`ipc.registered.test.ts`); Overview reads status and notes, the palette's search calls `knowledge_search`. A plan and an adversarial review precede the command-surface change (`CLAUDE.md`).
- **FR-005** MCP: `tervin_knowledge_search`, `tervin_memory_list`, `tervin_memory_append`, `tervin_fleet_status` in `tools()` with the `tervin_` prefix; passages and proposals behind `knowledge.serve_enabled`, its own switch beside `MCP_SERVER_KEY` (`agents.tsx:610`), because handing over a history and handing over file text are two decisions (`mcp_server.rs:53-57`); the hint at `strings.ts:1835-1836` keeps "no file contents" while the second switch is off and says what passages are when it is on; `settings.mcpserver.dom.test.tsx` reads both back.
- **FR-006** The notes file is written by `tervin-app` only: on a person's Approve or Add note, and into a worktree at launch; `block-engine` stays a reader and `no_route_here_writes_or_runs_anything` keeps passing. The render is deterministic from the rows and opens with a line saying it is rendered.
- **FR-007** No automatic injection: nothing retrieved enters a prompt or a Context Bundle (spec 028) unless the user attaches it; the launch prompt carries the notes path and the count, never the notes.
- **FR-008** No scheduled work: indexing runs on the startup walk's trigger or a press, embeddings are asked once per chunk and once per query, nothing polls.
- **FR-009** `TaskKind::KnowledgeIndex`, unit `chunks`, no total; the Overview row draws the count.
- **FR-010** Protocol revision stays `2025-06-18`; spec 033 owns moving it. When it lands, MRTR `input_required` on `tervin_memory_append` is a host-side second confirmation and does not replace the person's Approve.
- **FR-011** The MCP process opens `knowledge.sqlite3` read-only and `board.sqlite3` for the proposal row only; `tervin-work`'s `BEGIN IMMEDIATE` writes (`TODO.md:190`) are what make a second writer safe.
- **FR-012** Two routes in this spec carry file contents, which four promises in the tree say no code path does: `CLAUDE.md`'s honesty rule ("no file contents ... This holds for local endpoints too"), `SECURITY.md:109-112`, the `tervin mcp` header (`mcp_server.rs:35-40`) and its hint (`strings.ts:1835-1836`). Embedding sends chunk text to the chosen endpoint, and `tervin_knowledge_search` hands passages to an agent. Each is a consent the person gives in words that name the destination and the payload: the Local row's embeddings choice names the endpoint and "the text of every file indexed in this project" before it is saved (Constitution III, "Every outbound request names its destination on screen"), and `knowledge.serve_enabled`'s hint names "passages of this project's files, to any agent that runs `tervin mcp`". All four documents are amended in the same commit as the code, and nothing is built before Decision 4 is answered, because the constitution cannot loosen `CLAUDE.md`.

**Key entities**: `Chunk { path, start_line, end_line, text_hash }`; `Passage { path, start_line, end_line, text, fts_rank?, vec_rank?, score }`; `KnowledgeStatus { root, files, chunks, skipped, truncated, last_indexed?, embeddings: CapabilityLevel, vectors: CapabilityLevel, proposed: usize }`; `MemoryNote` as FR-002.

## Success Criteria

- **SC-001** Over a real pipe, an agent on every host whose config Tervin can see calls `tervin_knowledge_search` and receives passages; with `knowledge.serve_enabled` off it receives none and a sentence.
- **SC-002** `every_outbound_network_call_site_is_named_and_justified` is green with the embeddings site named; the chosen endpoint is loopback or user-named; no other byte of project text leaves during indexing or search.
- **SC-003** A proposal an agent made is never in the notes file until a person approved it: the file's bytes equal a render of the `approved` rows alone.
- **SC-004** The four Knowledge rows draw observed values or the named absence, with no bar and no total.
- **SC-005** `docs/PERFORMANCE.md` carries the two rows, each with its method.

## Assumptions

- `sqlite-vec`'s Rust crate links under the declared MSRV 1.82: unverified, no build was run; the FTS-only fallback is the plan if it does not.
- LM Studio and Ollama serve `/v1/embeddings` on their OpenAI-compatible route: unverified until observed, which is why `embeddings` starts `Partial`.
- A second process writing one proposal row at a time does not contend with the window's board writes beyond what `BEGIN IMMEDIATE` already handles.

## Changes outside this repository

None.

## Decisions for the owner

1. `knowledge_chunks` and `knowledge_vectors` live in a third file owned by `file-index`, not in `tervin-work` as `TODO.md:187` listed, on `paths.rs:36-42`'s own argument. [NEEDS CLARIFICATION: confirm the third file, or rule that `tervin-work` migrates both and `file-index` becomes a dependency of it.]
2. The Knowledge section gains `Reindex`, `Add note` and a `Proposed notes` row with Approve/Refuse, composed from D:282's one action slot: a design gap to draw in Claude Design.
3. US5 skills promotion: build in this spec, or keep the absence sentence and move it to its own spec.
4. The consent rule (FR-012). `CLAUDE.md` says no code path sends file contents, local endpoints included; v3 section 9 asks for embeddings through the local adapter and knowledge search on `tervin mcp`, which both do. [NEEDS CLARIFICATION: amend `CLAUDE.md`, `SECURITY.md` and the `tervin mcp` header so that a named, per-project consent counts as attaching, or keep the rule and ship FTS search in the window only, with no embeddings and no passages over MCP.]
