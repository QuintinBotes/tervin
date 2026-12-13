# Spec 014, built: what differs from the spec and why

The spec, its plan and its tasks are in `specs/014-knowledge-memory/`. This branch builds US3, US4,
US1 without embeddings, US2 and US5, in that order. Embeddings (T011 to T013, T016) and transcripts
(T032, T033) are left out.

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
