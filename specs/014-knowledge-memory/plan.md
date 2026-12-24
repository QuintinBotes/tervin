# Implementation Plan: Knowledge and memory

**Branch**: `014-knowledge-memory` | **Date**: 2026-11-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/014-knowledge-memory/spec.md`, checked against the tree at `74b5750`
(`wave-4-checkpoints`), and the owner's decisions of 2026-11-14 and 2026-11-15 in
`docs/superpowers/plans/2026-11-14-road-to-standard.md`.

## Summary

A content index is built per project, only once the person switches indexing on for that project.
`file-index` gains `chunk.rs` (whole-line spans), `fts.rs` (SQLite FTS5, `bm25`), `vectors.rs` and
`fusion.rs` (RRF, k = 60), over a third database, `knowledge.sqlite3`, that `file-index` owns and
migrates. Text search works offline and needs nothing else. Embeddings come from a model on this
machine (a `LocalEndpoint` answering `POST /v1/embeddings`) or from a remote embedder the person names
for that project behind a consent sheet listing the folders whose text is sent; both are one new
`OUTBOUND` site that carries file contents, `crates/agent-runtime/src/local/embeddings.rs`.

Around it: project memory as `memory_notes` rows in the board, proposed by agents over `tervin mcp`
and approved by a person, rendered to the `.tervin/memory/<project>.md` path the launch prompt
already names (US3); `tervin_fleet_status` over MCP (US4); promotion of an approved note to a skill
(US5); and an opt-in for transcripts in the window's search (US6).

Spec 048 removes Overview, where the Knowledge rows are drawn today, and moves the path index status
to Diagnostics. This plan puts the Knowledge section in Diagnostics beside it (Q2).

Protected, each covered by one `review-gate.md` (T002): the `knowledge.sqlite3` schema; the board
schema step for `memory_notes`; seven new IPC commands and a reshaped `LaunchPreview`; the new
outbound site carrying file contents; and two new `append_run` call sites (a person's note write, a
skill promotion) beside the five that exist. `crates/tervin-app/src/ledger.rs`'s header still says
"Two moments, and no others", which the launch rows in `work.rs` and the `tervin mcp` rows already
contradict; the review covers rewriting that argument rather than adding a sixth and seventh
exception to it silently.

## Technical Context

**Language/Version**: Rust 1.82 MSRV, verified on 1.97.1; TypeScript for Diagnostics, Settings and
the palette.

**Primary Dependencies**: `rusqlite` (already in the workspace at 0.40.2 with `bundled`) becomes a
dependency of `file-index`. No `sqlite-vec`: vectors are stored as `BLOB` rows and scored by a
cosine scan in Rust (departure below). `reqwest` as `local/mod.rs` already uses it.

**Storage**: `knowledge.sqlite3` under `data_dir()` (`paths.rs` gains `knowledge_db()`), its own
`user_version` starting at 1, keyed by project root; `memory_notes` as the next free board
`SCHEMA_VERSION` (5 today; 001, 012, 013 and 015 each want a step, and a shipped step is never
edited). Settings keys `knowledge.enabled.<root hash>`, `knowledge.embedder.<root hash>`,
`knowledge.transcripts.<root hash>` and `knowledge.serve_enabled`.

**Testing**: unit tests inline in `file-index`; `crates/tervin-app/tests/knowledge.rs` (new) on a
real fixture tree and a real `knowledge.sqlite3`; a hand-written HTTP server on loopback answering
`/v1/embeddings` for the embedder; `crates/tervin-app/tests/mcp_stdio.rs` (new) spawning the built
`tervin mcp` and speaking JSON-RPC over its real stdin and stdout; `cargo bench -p file-index` for
`docs/PERFORMANCE.md`; live LM Studio or Ollama behind `TERVIN_LIVE_EMBEDDINGS=1`.

**Constraints**: nothing is read from a file's content until indexing is on for its project; no
chunk text leaves the machine except to the embedder the person chose and consented to for that
project; nothing retrieved enters a prompt or a Context Bundle unless the person attaches it; no
scheduled work and no retry timer; `block-engine` stays a reader of `.tervin/`; a proposal is never
in the notes file until a person approved it; progress is a count with no total.

**Scale/Scope**: four new modules in `file-index`, one in `agent-runtime`, a new
`crates/tervin-app/src/knowledge.rs`, edits to `mcp_server.rs`, `work.rs`, `tasks.rs`, `paths.rs`,
`task.rs`, `tervin-work`'s `store.rs` and `model.rs`; three surfaces after 048; five documents.

## Constitution Check

| Principle | Status | How this plan meets it |
|---|---|---|
| I Honesty | Pass | `embeddings` and `vectors` are `CapabilityLevel`: `Partial` until a response is observed. The search answer names its `mode` (`fts` or `fused`) and why. Notes are a self-report by their author, framed as one. |
| II Real-thing testing | Pass | A real fixture tree, a real SQLite file, a loopback HTTP server speaking `/v1/embeddings`, the built `tervin mcp` over real pipes. Live embedders behind a variable. |
| III Consent | Pass with required review | Indexing per project on a press; a remote embedder only behind a sheet listing the folders sent; passages over MCP behind their own switch (Q1). The four documents that say no code path sends file contents are amended in the commit that adds the route. |
| IV Gate integrity | Pass with required review | Two schemas, seven commands, an outbound site and two Ledger moments: T002 before every `[REVIEW]` task. No rule, approval or audit path changes. |
| VII One list | Pass | `TaskKind` gains one arm; the MCP `tools()` stays the one list of verbs; the embedder is a `LocalEndpoint` or a named remote, never a second endpoint type. |
| VIII Smallest change | Pass | The bounded walk's `Snapshot` is the file list; `CapabilityLevel`, `TaskProgress`, `converse` and the `.tervin/memory` path are reused. A cosine scan replaces a native vector extension. |

## Spec claims checked against the tree

Verified by symbol at `74b5750`: `file-index` is `lib.rs` and `fuzzy.rs` with `MAX_ENTRIES`,
`MAX_DEPTH`, `WALK_BUDGET` and `Snapshot`, no `rusqlite`; `rusqlite` with `bundled` in
`block-engine` and `tervin-work`, `libsqlite3-sys` 0.38.2; `workspace_db` and `board_db` in
`paths.rs` and no `knowledge_db`; board `SCHEMA_VERSION` 5, `block-engine` 2; the deliberately absent
tables in `tervin-work/src/store.rs`, `model.rs` and `docs/ARCHITECTURE.md`; `local/mod.rs` speaking
`/v1/models` and `/v1/chat/completions` only, `LocalEndpoint`, `known_local_endpoints` all on
`127.0.0.1`; `Site` and `OUTBOUND` in `nothing_leaves_this_machine.rs` with nine entries;
`mcp_server.rs` at `PROTOCOL_VERSION` "2025-06-18", `ENABLED_KEY`, `SWITCHED_OFF`, `MOST_ROWS`,
`tools()` naming `tervin_recent_runs` and `tervin_verify_ledger`, `converse`; `APPROVAL_REFUSAL` in
`ctl.rs`; `ActionKind`'s five arms; `launch_prompt` naming `.tervin/memory/<project>.md` and nothing
writing it; `spec_save` as the one `.tervin/` writer; `TaskKind::{ProjectIndex, HistoryRetention}`,
`TaskProgress`, `progress_is_a_count_that_no_bar_can_be_drawn_from`; `index_project`;
`path_index_status` and `path_index_rebuild` registered; no `knowledge_*`, `memory_*` or `fleet_*`
command; `threads_recent`, `Store::list_threads`, `Store::thread_events`; `McpConfigKind`'s four
arms; no Muse adapter; no `knowledge.` setting key.

### Already built

- Nothing of US1 to US6. What exists and is reused: the bounded walk and its `Snapshot`, the
  `project_index` background task, `path_index_status` and `path_index_rebuild`, Overview's three
  Knowledge rows (`knowledgeRows` in `ui/src/surfaces/overview/useOverview.ts`), the `tervin mcp`
  process with its switch and Ledger rows, `CapabilityLevel`, and the notes path in the prompt.

### Where the spec is wrong or stale

1. **Overview is built**, not `UnbuiltSurface` (spec 011 T014). Its Knowledge section draws three
   rows (Files indexed, Indexing, Embeddings "none" / "Tervin indexes paths, not content."); the
   spec's "Last indexed" row is not drawn, and the third row is labelled "Embeddings", not
   "Embeddings model". `UNBUILT` holds only `insights`.
2. **Overview goes in spec 048** (phase 2) and the path index status moves to Diagnostics (048
   T081). The spec's "Overview reads status and notes" has no surface to land on after 048.
3. **`MCP_SERVER_KEY` is the UI's name** (`agents.tsx`); the server's constant is `ENABLED_KEY`.
4. **Decision 4 is answered** for embeddings (2026-11-14): indexing per project, text search
   offline, embeddings local or from a remote embedder named per project behind a consent sheet
   listing the folders sent. The spec's FR-003 allows only a `LocalEndpoint`; the remote case is new
   and is this plan's. The answer does not mention passages handed to an agent over MCP (US2), which
   stays open as Q1.
5. **`sqlite-vec` is not needed.** At the spec's own 50,000-chunk bench, a cosine scan over
   384-float vectors is 19.2 million multiply-adds per query; the bench (T013) measures it. A native
   extension with an unverified MSRV is the fallback only if the scan misses the budget.
6. **`CapabilityLevel` has a fourth arm** ("not yet probed"), beyond the three the spec names.
7. **`rusqlite` is locked at 0.40.2**, not 0.40.1.
8. **`append_run` has five production call sites**, not the two the Ledger header describes:
   `ledger.rs` (`record_block`, `record_refusal`), `mcp_server.rs` and two in `work.rs`
   (`task_launch`).
9. Stale line numbers throughout (`SECURITY.md` promise now `:122-125`, table `:144-154`; the
   `tervin mcp` hint `strings.ts:1893`; `no_route_here_writes_or_runs_anything`
   `workspace_dir.rs:1903`; `every_capability_a_runtime_declares_absent_says_why`
   `capability_surface.rs:797`; the TODO line `TODO.md:248`). Symbols are unchanged.

## Where each interface task lands after spec 048

| Slot | 048 screen | 048 phase |
|---|---|---|
| Knowledge section (four rows, Reindex, Add note, Proposed notes, the per-project switch, transcripts opt-in) | Diagnostics, beside the path index status (048 T081) | 6 |
| Embedder choice and the consent sheet listing folders | Diagnostics' Knowledge section; the local endpoint list stays spec 009's row in Settings, Agent tools (048 T089) | 6 |
| `knowledge.serve_enabled` switch beside the MCP server switch | Settings, Advanced (048 T091) | 6 |
| Search in the palette | Palette (048 T031) | 2 |
| `.tervin/skills/` row | Settings, Advanced (048 T091) | 6 |

## Open questions

Owner decisions, each with this plan's default:

- **Q1 (spec Decision 4, the MCP half)** May `tervin_knowledge_search` hand passages of file text to
  any agent that runs `tervin mcp`? Default: yes, behind `knowledge.serve_enabled`, off by default,
  its hint naming "passages of this project's files, to any agent that runs `tervin mcp`". T034.
- **Q2 (new)** Where the Knowledge section lives once 048 removes Overview. Default: Diagnostics,
  beside the path index status. T035.
- **Q3 (spec Decision 1)** A third database owned by `file-index`, or tables in `tervin-work`?
  Default: the third file, on `paths.rs`'s own one-file-per-migrating-crate argument. T036.
- **Q4 (spec Decision 3)** Build US5 (promote to a skill) here, or leave it to spec 038? Default:
  build here, writing agentskills.io's `SKILL.md` shape so 038's listing reads it. T037.
- **Q5 (spec Decision 2)** Reindex, Add note and Proposed notes are composed from the section's one
  action slot, not drawn. Default: composed, listed in 048's `seen.md`. T038.

## Project Structure

### Documentation (this feature)

```text
specs/014-knowledge-memory/
├── spec.md
├── plan.md          # this file
├── review-gate.md   # written by T002
└── tasks.md
```

### Source Code (repository root)

```text
crates/file-index/src/{chunk,fts,vectors,fusion,store}.rs   # NEW: chunks, FTS5, vectors, RRF, knowledge.sqlite3
crates/file-index/benches/knowledge.rs                     # NEW: query time, chunks per second
crates/tervin-core/src/{paths,task}.rs                     # knowledge_db(); TaskKind::KnowledgeIndex
crates/agent-runtime/src/local/embeddings.rs               # NEW: POST /v1/embeddings, one OUTBOUND site
crates/tervin-work/src/{store,model}.rs                    # memory_notes step, MemoryNote
crates/tervin-app/src/knowledge.rs                         # NEW: commands, render, promote
crates/tervin-app/src/{mcp_server,tasks,work,lib,ledger}.rs
crates/tervin-app/tests/{knowledge,mcp_stdio,nothing_leaves_this_machine,capability_surface}.rs
ui/src/surfaces/diagnostics/, ui/src/surfaces/settings/, ui/src/components/CommandPalette.tsx, ui/src/lib/{api,strings}.ts
docs/ARCHITECTURE.md, docs/PERFORMANCE.md, SECURITY.md, CLAUDE.md
```

## Complexity Tracking

| Departure | Why | Simpler alternative rejected because |
|---|---|---|
| A third SQLite file | `paths.rs` argues one `user_version` per migrating crate; `file-index` would otherwise depend on `tervin-work` | Tables in `board.sqlite3` make the board migrate the index and couple two crates that share nothing |
| Cosine scan instead of `sqlite-vec` | No native extension, no unverified MSRV, measured by T013 | `sqlite-vec` adds a C build whose link under 1.82 nobody has observed |
| Two new Ledger moments | A note write and a skill write are files a person caused and an agent will read | Writing them unrecorded leaves the one record the product asks to be believed about silent on a file it wrote |
