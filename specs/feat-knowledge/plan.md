# Spec 014, built: what differs from the spec and why

The spec, its plan and its tasks are in `specs/014-knowledge-memory/`. This branch builds US3, US4,
US1 without embeddings, US2 and US5, in that order. A second pass (2026-12-17) builds embeddings
(T006, T011 to T013, T016) and transcripts (T032, T033).

Second pass, protected surfaces: `knowledge.sqlite3` goes to version 2 (`files.thread_id`, `vectors`;
a version 1 file is brought forward in place, held by a version 1 fixture in `store.rs`'s tests);
`knowledge_search` answers `{ mode, reason, passages }` and `knowledge_settings_save` takes one
change (`{ on?, transcripts?, embedder? }`, a field left out left as it is, so a press on a stale
form restores nothing it did not press); a version 1 file is not read until it is brought forward; `agent-runtime/src/local/embeddings.rs`
is a new `OUTBOUND` site. How it differs from the spec:

- **Remote is the person's word, not the address's.** An embedder chosen as remote asks consent
  whatever its address; one chosen as local must be on a loopback address or is refused. So the
  stricter rule wins when the two disagree, and the loopback fixture can stand in for a remote one.
- **A folder is a top-level folder of the files the index read**, `.` standing for the root's files:
  what the sheet lists is what the embedder would be sent. Consent is the exact list; any change
  stops every request, the query's included.
- **`tervin mcp` asks no embedder.** Its search stays by words, so an agent's query never reaches
  an embedder, and it never serves a transcript.
- **The palette does not offer a transcript passage**: choosing a row opens a file, and a
  transcript is none. Transcripts are found from Diagnostics' search.
- **A Thread is the project's when it ran in the project's folder, or was launched in a worktree cut
  from it** (its launch names the project as its repository). A folder name shared by two projects
  decides nothing. A forgotten Thread, and every transcript once the switch is off, is out of what a
  search answers at once, before the next reindex takes its rows away.
- **The embedder's last answer is kept in settings** (`knowledge.answered.<root>`, written by no
  command but search and reindex), so `Supported` survives a restart with the time it was seen.
- No `fts.rs`: the FTS5 search stayed in `store.rs`, where the first pass put it. The fixtures of
  T001 are written by each test into a temporary directory; the loopback embedder is
  `crates/tervin-app/tests/support/embedder.rs`.

- **`tervin_memory_list` gives no text for a note nobody approved.** The spec has every row carry its
  text. That would hand one agent what another wrote before a person read it, so a proposed or a
  refused row carries its id, state and time only.
- **A note's text is refused if it holds an invisible or reordering character**, so what a person
  approves is what an agent reads.
- **`.tervin/memory/.gitignore` names itself and the render, and nothing else.** Without it the rendered file leaves the checkout dirty,
  and a verdict refuses to merge into a dirty checkout.
- **A file Tervin did not render is never replaced**, at the notes path, in the project or a worktree.
- **The notes table is board step 9, in one function** (`memory_notes_step`), also run by the
  batch on a fresh file. Seven and eight are taken by branches landing beside this one; the
  coordinator renumbers at the merge.
- **`memory_notes` has no `thread_id`**: nothing would read it.
- The stdio tests are in `tests/mcp_wire.rs`, which was already the file that spawns the binary.
