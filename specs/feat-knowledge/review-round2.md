# Review of the built diff, round 2 (the one review of the second pass), 2026-12-17

`codex exec -m gpt-6.3-astra --sandbox read-only --ephemeral -c model_reasoning_effort=high`, over
`git diff origin/v3-p4-models...HEAD` at 2031dd16. Verdict: **NO-GO** (7 P1, 6 P2, 3 P3). Every
finding was introduced by this pass. All are fixed in 130e1f09; each test was seen failing first.
The full answer is below the dispositions.

## What was done with each finding

| Finding | Fix | Test |
|---|---|---|
| P1-1 an environment proxy carries the text | the embeddings client is built with `no_proxy()` | `agent-runtime/tests/embeddings_proxy.rs` |
| P1-2 the palette searches a command's answer | no search while a command asks for its answer | `an_answer_a_command_asks_for_is_never_searched` |
| P1-3 a revoked choice may still be sent to | the choice is read again at dispatch; folders and batch read in one transaction | `a_choice_withdrawn_while_a_key_is_read_sends_nothing` |
| P1-4 a stale form restores consent | `knowledge_settings_save` takes one change; a field left out is left as it is | `a_press_on_a_stale_form_changes_only_what_it_pressed`, DOM tests |
| P1-5, P2-8 Thread ownership by folder name | a Thread is the project's where it ran, or launched in a worktree cut from it | `a_thread_is_the_projects_only_where_it_ran_there_or_in_a_worktree_cut_from_it` |
| P1-6 a forgotten Thread stays searchable | its rows are taken away on forget, and a search drops a Thread that no longer exists | `a_forgotten_thread_and_a_switch_turned_off_are_not_found_before_the_next_reindex` |
| P1-7 a key in the URL path reaches errors | errors name the origin only, `without_url()` | `an_error_names_the_origin_and_never_the_path_a_key_may_be_in` |
| P2-9 a version 1 file read before the upgrade | `open_to_read` answers nothing below version 2 | the version 1 fixture test |
| P2-10 a late vector for a reused id | a vector is stored only while the chunk holds the text it was made from | `a_vector_for_text_its_id_no_longer_holds_is_not_kept` |
| P2-11 the transcripts switch resends all | the index is dropped only when `on` changes | `changing_transcripts_keeps_every_vector_and_sends_nothing_again` |
| P2-12 startup embeds, docs say not | SECURITY.md and the `OUTBOUND` row now say the startup reindex asks | (wording) |
| P2-13 results stay after transcripts off | the host drops them at once; the window clears what was found | `turning_transcripts_off_clears_what_was_found_under_them` and the Rust test above |
| P3 no Block in the transcript fixture | the fixture adds a Block with coloured output; its text is found | `after_the_opt_in_and_a_reindex...` |
| P3 fused DOM test ran FTS | the stub's mode is set per test; fused is asserted | the fused DOM test |
| P3 one long line passes the cap | the cap holds inside one line | `a_transcript_is_cut_to_what_a_file_may_hold_even_in_one_line` |

Standing: events a retention sweep takes from a Thread that survives stay in the index until the
next reindex. The saved embedder address is still shown in the person's own window.

## The review as written

# Review of `feat-knowledge`

**7 P1 findings, 6 P2 findings, 3 P3 findings.** The consent boundary needs another pass before merge.

I reviewed `git diff origin/v3-p4-models...HEAD`, the spec and second-pass plan, and the surrounding launch, storage, networking and UI code. I also reproduced two SQLite faults using the branch's SQL against an in-memory database. No repository files changed. I did not run the full Rust or React suites.

## P1 — Security and consent

### 1. A local embedder can send project text through a remote proxy

[embeddings.rs:67](crates/agent-runtime/src/local/embeddings.rs#L67) · [local/mod.rs:1497](crates/agent-runtime/src/local/mod.rs#L1497)

The shared `endpoint_client()` restricts redirects but leaves automatic proxy discovery enabled. I checked the installed `reqwest 0.12.28` and `hyper-util` sources. Environment proxies apply even to loopback unless explicitly excluded.

**Trigger:** Launch Tervin with `HTTP_PROXY=http://proxy.example.com:8080` and no `NO_PROXY`. Choose `http://127.0.0.1:1234/v1` as local and reindex.

The proxy receives the plaintext embedding request, including project passages and any configured bearer header. The UI promises that the text stays on this machine.

Use a dedicated client with `.no_proxy()` and retain the origin restriction.

### 2. The command palette sends non-search input to the embedder

[CommandPalette.tsx:412–433](ui/src/components/CommandPalette.tsx#L412) · [CommandPalette.tsx:592](ui/src/components/CommandPalette.tsx#L592) · [CommandPalette.tsx:1793](ui/src/components/CommandPalette.tsx#L1793)

The palette uses `query` both for searching and for answering commands that request additional input. The embedding effect runs in both states.

**Trigger:** Configure a remote embedder and finish indexing. Select **Open preview**, type `http://localhost:3000/?token=private-value`, and pause for 150 ms.

That address goes to the remote embedder before Return, even if the person subsequently cancels. Rename-tab and save-layout answers follow the same path.

Disable knowledge search while `ask !== null`, including cancellation of pending debounce timers.

### 3. Revoking consent does not reliably prevent the next outbound request

[knowledge.rs:718–741](crates/tervin-app/src/knowledge.rs#L718) · [knowledge.rs:1134–1150](crates/tervin-app/src/knowledge.rs#L1134)

Both search and indexing check permission before potentially slow work. Neither checks again immediately before dispatch. The indexing path also reads the consented folders and selects the batch in separate SQLite snapshots.

**Trigger:** Choose an embedder whose key is available only through a slow login shell. Start a search or reindex, then press **Stop using it** while the shell is resolving the key. Let the shell return successfully.

The captured client and request still go out after the choice has been revoked. A concurrent reindex can likewise change the indexed folders between `ready()` and `unembedded()`.

Bind consent to a settings generation and a consistent index snapshot. Revalidate at dispatch, including after resolving credentials.

### 4. A stale settings form can restore revoked remote consent

[useTextSearch.ts:39–60](ui/src/surfaces/diagnostics/useTextSearch.ts#L39) · [knowledge.rs:1304–1319](crates/tervin-app/src/knowledge.rs#L1304)

Every control resubmits the entire previously read choice. The host accepts it without checking which revision the UI edited. The three settings are also committed independently.

**Trigger:** With a remote embedder configured, press **Stop using it**, then toggle transcripts before the refreshed status arrives. The second request contains the old embedder and its consented folders. If it completes last, the embedder is restored and indexing sends the files again.

This is especially problematic with multiple workspace windows. Use an atomic, revision-checked settings update and serialize pending UI changes.

### 5. Transcript ownership can cross project boundaries

[knowledge.rs:1178–1193](crates/tervin-app/src/knowledge.rs#L1178)

The ownership check accepts a matching folder name plus membership anywhere beneath Tervin's shared worktree directory. It never establishes which project owns that worktree.

**Trigger:** Have projects `/clients/a/api` and `/clients/b/api`. Store a Thread attributed to `api` running in the second project's Tervin worktree. Enable transcript search only for the first project and reindex.

The first project can index the second project's conversation. The second-pass plan acknowledges this shortcut, but it breaks the per-project opt-in guarantee.

Resolve ownership using the persisted repository or Task project root. Fail closed where ownership cannot be established.

### 6. Forgetting a Thread leaves its conversation searchable

[store.rs:249–279](crates/file-index/src/store.rs#L249) · [knowledge.rs:707](crates/tervin-app/src/knowledge.rs#L707) · [commands.rs:6495–6513](crates/tervin-app/src/commands.rs#L6495)

The new index contains an independent persistent copy of prompt and reply text. Thread deletion, clear-history and retention do not invalidate that copy.

**Trigger:** Index an opted-in, observed Thread containing `confidential-aardvark`. Forget that Thread in Agents. Search Diagnostics for the unique phrase before another reindex.

The deleted conversation remains retrievable. An in-progress index can also commit a copy acquired before deletion.

The knowledge index must participate in the existing forget and retention lifecycle, including coordination with in-flight indexing.

### 7. Keys embedded in endpoint URLs escape into settings and visible errors

[embeddings.rs:74–105](crates/agent-runtime/src/local/embeddings.rs#L74) · [knowledge.rs:1081–1089](crates/tervin-app/src/knowledge.rs#L1081) · [knowledge.rs:878–884](crates/tervin-app/src/knowledge.rs#L878)

The address parser deliberately computes a safe origin, but request failures interpolate the complete URL. The resulting error is persisted in `knowledge.answered.*`, returned to the window and included in task detail. The saved embedder itself also returns its raw URL.

**Trigger:** Configure `https://embed.example.com/private-key-123/v1` and receive HTTP 503.

`private-key-123` appears in the stored error and Diagnostics. It can survive removal of the embedder because the answered record is retained.

Reject credential-bearing URLs where possible and use only the sanitized origin in errors. Strip URLs from underlying transport errors as the existing model discovery code does.

## P2 — User-visible correctness

### 8. Normal Tervin-launched Threads are excluded from transcript indexing

[knowledge.rs:1189](crates/tervin-app/src/knowledge.rs#L1189) · [commands.rs:6837–6848](crates/tervin-app/src/commands.rs#L6837) · [thread.rs:243](crates/tervin-core/src/thread.rs#L243)

`transcripts()` requires `thread.project == Some(folder_name)`. `Thread::new()` initializes that field to `None`. The ordinary composer launch records the project in `thread.launch.project`, and registration updates the cwd and worktree without populating `thread.project`. Board launches follow the same pattern.

**Trigger:** Start a Thread from the composer in `/projects/proj`, send a unique prompt, enable transcripts and reindex.

The Thread is filtered out before its events are read.

The integration fixture masks this defect by manually populating `thread.project` at [knowledge.rs:755](crates/tervin-app/tests/knowledge.rs#L755).

### 9. A version 1 database fails on a read-first upgrade

[store.rs:164–171](crates/file-index/src/store.rs#L164) · [store.rs:343–352](crates/file-index/src/store.rs#L343) · [store.rs:450](crates/file-index/src/store.rs#L450)

Only writable `Knowledge::open()` performs migration. `open_to_read()` accepts version 1 and executes queries that require version 2.

**Trigger:** Upgrade with an existing version 1 index and call `tervin_knowledge_search` before the window has opened the database for writing.

I reproduced `no such column: files.thread_id` using the supplied version 1 fixture. The same query succeeded after migration.

Support version 1 read queries or ensure migration occurs before a reader can use the new schema.

### 10. A delayed embedding response can attach to different text

[vectors.rs:38–45](crates/file-index/src/vectors.rs#L38) · [store.rs:138–144](crates/file-index/src/store.rs#L138) · [knowledge.rs:1154–1160](crates/tervin-app/src/knowledge.rs#L1154)

`store_vectors()` verifies that the numeric chunk ID exists. SQLite can reuse that ID after deletion. The host's generation counter protects runs sharing an `Indexing` instance, but it provides no database-level protection between independent writers.

**Trigger:** Writer A requests a vector for the highest chunk ID. While the request is outstanding, writer B replaces that chunk with different text. A subsequently stores its response.

I reproduced the stale vector attaching to the replacement row in memory. That passage is then considered embedded and can remain incorrectly ranked across future unchanged reindexes.

Use an immutable chunk identity or verify a content digest and project when committing responses.

### 11. Changing transcript preferences resends every indexed file

[knowledge.rs:1304](crates/tervin-app/src/knowledge.rs#L1304) · [knowledge.rs:655–662](crates/tervin-app/src/knowledge.rs#L655) · [store.rs:306–316](crates/file-index/src/store.rs#L306)

Every settings save calls `save_switch()`, which forgets the project even when indexing was already enabled. Cascading deletes remove all its vectors.

**Trigger:** Finish embedding an unchanged 50,000-passage project, then enable transcripts.

The next index sends all 50,000 passages again, at least 1,563 requests with the current batch size. A transcript-only preference change can therefore produce substantial remote charges.

Preserve indexed files and compatible vectors across settings changes that leave indexing enabled.

### 12. Startup sends embedding requests despite the published guarantee

[state.rs:1598–1602](crates/tervin-app/src/state.rs#L1598) · [knowledge.rs:609](crates/tervin-app/src/knowledge.rs#L609) · [SECURITY.md:156](SECURITY.md#L156)

**Trigger:** Configure an embedder, quit Tervin, change a file inside an already consented folder, and relaunch.

The startup walk invokes `spawn_index()`, which invokes `embed()` and sends the changed passage. Both the security document and outbound inventory explicitly promise no startup embedding.

The continuing folder consent is valid here. The defect is the discrepancy between actual network behaviour and the published guarantee.

### 13. Turning transcripts off leaves existing results visible

[useTextSearch.ts:70–84](ui/src/surfaces/diagnostics/useTextSearch.ts#L70) · [knowledge.rs:707](crates/tervin-app/src/knowledge.rs#L707)

**Trigger:** Find a transcript in Diagnostics, then disable transcript indexing.

The current result remains displayed. A delayed search can also repopulate it after the switch changes because `asked.current` is not invalidated. The host meanwhile always passes `true` for transcript inclusion in window searches.

Clear and invalidate results on preference changes, and enforce the current transcript preference at read time.

## P3 — Test coverage and edge cases

- **The transcript fixture never inserts a Block.** [tests/knowledge.rs:746–765](crates/tervin-app/tests/knowledge.rs#L746) claims to create a Thread and a Block but inserts only a prompt. Removing all Block indexing would leave these tests green. The opt-out test also verifies returned results and counts, without establishing whether `thread_events()` was called.
- **The fused-mode DOM test exercises FTS.** [knowledge.dom.test.tsx:45](ui/src/surfaces/diagnostics/knowledge.dom.test.tsx#L45) hard-codes `mode: "fts"`. The test at [line 293](ui/src/surfaces/diagnostics/knowledge.dom.test.tsx#L293) supplies vector ranks but asserts “By words.” It cannot detect a broken fused-mode rendering branch.
- **The transcript size bound is bypassed by a long line.** [knowledge.rs:1243–1253](crates/tervin-app/src/knowledge.rs#L1243) appends 1,000-byte pieces before checking the 512 KiB limit. A single sufficiently long prompt or reply exceeds the stated cap.

## Checks that passed review

- The MCP knowledge search explicitly excludes transcript rows, and its execution path does not invoke an embedder.
- The embedding batch SQL excludes rows with `thread_id`.
- The writable migration preserves existing version 1 file passages and applies schema changes transactionally.
- The Rust and TypeScript shapes for `Found`, `KnowledgeSettings`, `KnowledgeStatus`, `Passage` and `CapabilityLevel` agree.
- The three new settings prefixes are correctly covered by `OWNED_PREFIXES`.

I found no direct path that writes embedding request bodies or resolved environment-variable bearer values into the Ledger. The URL-based disclosure in finding 7 remains a separate problem.

**NO-GO**