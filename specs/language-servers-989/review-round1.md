## Correctness review

I found **two P1 blockers** and several P2 correctness issues. The most consequential failures concern consent, diagnostic attribution across windows, and work continuing after the panel has closed.

I reviewed `git diff 76e944d7` against the plan and the surrounding implementation. I also exercised the actual React hook and CodeMirror in an in-memory jsdom harness with controlled IPC responses. No files were changed.

All line numbers refer to the current working tree.

## P1 — Release blockers

### 1. Program discovery can execute a project-owned program before consent

**Introduced here.** `crates/tervin-app/src/language_server.rs:380–395, 414–437`

`find()` calls `rustup_behind()` and potentially executes `rustup_which()` before checking whether the discovered program is inside the project or a Thread checkout.

**Concrete input:** An absolute PATH directory inside the project contains a short `rust-analyzer` wrapper mentioning `rustup`, together with an executable `rustup`.

Opening an `.rs` file invokes `lsp_state`. That can execute the project's `rustup` during discovery, before the consent question appears. Setting its working directory to `/` does not change who supplied the executable.

The existing project-program test at `tests/language_server.rs:399` misses this branch.

Both the candidate and any discovery helper need validation before execution.

### 2. The generic settings writer can create language-server consent

**Introduced here through a missing registration.** `crates/tervin-app/src/language_server.rs:451–457`, `commands.rs:14407–14461`

The new consent key prefix is absent from `OWNED_PREFIXES`. Consequently, `settings_set` accepts records that `agreed()` treats as authoritative consent.

**Concrete input:** In a fresh test application state, use the generic settings writer to store an agreement matching the discovered server for the canonical project root. Then call `sync()` for that project's `.rs` file without ever calling `switch()`.

The host accepts the agreement and starts the server.

This contradicts the repository's existing protection for consent records. The equivalent knowledge-setting protection even has a regression test at `tests/knowledge.rs:499`.

This finding concerns the generic IPC writer. I did not find a corresponding route through `settings.toml`.

## P2 — Correctness and lifecycle failures

### 3. Two windows can associate one window's version with another window's text

**Introduced here.** `language_server.rs:623–628, 1044–1071`, `ui/src/components/LanguageServer.tsx:138–140`

`sync()` updates the document and subsequently obtains its return row through a separate lock acquisition.

**Concrete interleaving:**

1. Window A submits `good` for `a.rs`, receiving version 1 internally.
2. Before A constructs its return row, window B submits `bad`, assigning version 2.
3. A gets the row containing version 2 and records that number against its own `good` text.
4. The server reports an error for version 2.

A now displays B's error against `good`. A hover or definition from A also passes the host's version check because `ask()` does not check document ownership.

The sync acknowledgement must identify the exact submission accepted.

### 4. Restarting a server reuses versions that another window still trusts

**Introduced here.** `language_server.rs:271–277, 876, 1045`, `LanguageServer.tsx:136, 152–160, 210–212`

Each server starts its version counter at zero. The window retains `sent.current` when it observes another window switching the server off.

**Concrete input:** A submits `good` as version 1. B switches the server off, restarts it and submits `bad` as version 1 before A observes an empty document state.

A accepts the replacement server's report because the path and number match its previous submission.

**Reproduced:** The actual hook drew an error underline under `goo` in `good` using the replacement server's report for `bad`. It did not resubmit A's text.

Versions need a server-instance identity, or equivalent invalidation across restarts.

### 5. A late state response can put old text back after the panel closes

**Introduced here.** `LanguageServer.tsx:131–181`, `ui/src/App.tsx:1525`

Cleanup queues a close, but outstanding `look()` calls remain active. An unmounted hook retains its last `now.current`.

**Concrete input:** Delay the initial `idle` response for `a.rs`. Close the panel, reopen it, edit the file and let the new panel submit its text. Release the original response.

**Reproduced:** The recorded sync sequence was:

```text
a.rs   close
a.rs   old
a.rs   new
a.rs   old
```

The shared promise chain serializes these operations perfectly, including the obsolete last operation. The server finishes with the older text.

### 6. A delayed definition can navigate away from a different file

**Introduced here.** `LanguageServer.tsx:219–240`, `MarkdownView.tsx:734–739`

The response guard checks the original CodeMirror document object. Destroying that editor does not change its document object.

**Concrete input:** Press F12 in `a.rs`, switch to `b.rs`, then deliver the definition response pointing to `c.rs`.

**Reproduced:** The hook opened `c.rs` from the panel currently showing `b.rs`.

Closing the panel altogether also leaves an outstanding definition capable of invoking its old navigation callback. Describe and multiple-definition results have a related problem when two files contain identical text.

### 7. Diagnostic refresh can label an answer with a version the server has never received

**Introduced here.** `language_server.rs:1068–1071, 1112–1119, 1147–1166, 1429–1431, 1548–1551`

`open()` advances `doc.version` before `flush()` succeeds. `pull()` checks `opened`, but does not check whether `doc.text` is still waiting.

**Concrete input:** A pull-capable server has version 1 open. Block its reader with more than 1 MiB queued, submit version 2, and have it request `workspace/diagnostic/refresh`. Let it answer that diagnostic request before the pending change is flushed and its pull is cancelled.

The request is about version 1, but `Waiting::Pull` records version 2. Its answer can consequently pass `Doc::report()` for version 2.

The host needs separate submitted and transmitted versions.

### 8. Unnumbered reports can be arbitrarily stale

**Introduced here.** `language_server.rs:1458–1467`, `ui/src/lib/strings.ts:2510`

An unnumbered report inherits whatever version is current when the message arrives.

**Concrete input:** Send `bad`, then `good`, then `better`. After all three changes enter the writer queue, deliver the unnumbered diagnostic computed for `bad`.

It is drawn against `better`. The warning that reports can be *one edit old* understates the uncertainty. The report could also belong to a previous opening of the file.

The existing test at `tests/language_server.rs:495` verifies the flag, without testing delayed delivery.

### 9. A late numbered report erases a valid newer report

**Introduced here.** `language_server.rs:1458–1467, 1560–1565`

The host replaces `doc.pushed` before filtering by version.

**Concrete input:** For current version 2, deliver a valid version-2 error, followed by a delayed version-1 report.

The second report replaces the first. `Doc::report()` then filters it out, leaving no report. The error disappears and the bar says the server has not answered.

An obsolete report should be discarded before modifying the stored current report.

### 10. Off and project changes can race past the final start check

**Introduced here.** `language_server.rs:567–570, 812–817, 831–864`, `commands.rs:14971–14984`

The `slots` lock serializes registration and retirement. It does not serialize the underlying consent deletion or project-root mutation.

**Concrete interleaving:** Pause `start()` immediately after line 817. Turn the switch off in another window, allowing `kv_delete` to complete, or change the project root. Resume the original start.

The original process can still spawn before the waiting retirement acquires `slots`. Retirement subsequently stops it, but the program has already executed.

The quitting flag is better protected because `stop_all()` sets it while holding the same lock as `start()`.

### 11. Turning off can fail when the displayed file disappears

**Introduced here.** `language_server.rs:540–543, 566–574`

The off path resolves the original file through `place()` before deleting consent or retiring the server.

**Concrete input:** Start the server for `a.rs`, delete `a.rs` externally while its editor remains open, then press Turn off.

Canonicalization fails. The server continues running and its consent remains stored.

Revocation should work independently of whether that particular file still exists.

### 12. A failed pipe write can leave a permanently “running” server

**Introduced here.** `language_server.rs:1247–1255, 1376–1390`

The writer clears its watchdog timestamp and returns on a write error without ending the server.

**Concrete input:** Have the server answer initialization, close its stdin, keep stdout open and remain alive. Submit a document change.

The writer exits. The watchdog sees no outstanding write and the process watcher sees a living process. The bar can continue claiming the server is running until another send happens to encounter the disconnected queue.

### 13. The outbound queue can retain roughly 2 GiB for one server

**Introduced here.** `language_server.rs:41–46, 966–974, 1414–1445`

The queue is bounded by message count. The byte threshold applies only to document text. Answers to server requests echo their IDs without a corresponding byte budget.

**Concrete input:** A server stops consuming stdin while continuing to send requests with very large string IDs, each within the 8 MiB frame limit.

Up to 256 large reply frames can accumulate before the queue rejects another message. That is approximately 2 GiB, excluding serialization and parsing allocations.

The 30-second watchdog does not guarantee that the application survives that allocation pressure.

### 14. Descendant cleanup can signal an unrelated process

**Introduced here.** `language_server.rs:1350–1355, 1646–1667`

The original process group is protected by retaining its unreaped leader. Individual descendants lack equivalent lifetime protection.

**Concrete interleaving:** A descendant is enumerated, exits and is reaped before `process::read()` runs. Its PID is reused by an unrelated process. The tracker records the replacement's start time without verifying its parent.

That unrelated process now passes the later `still_there()` comparison. There is also a second interval between `still_there()` and `kill()`, during which the code performs another descendant traversal.

The existing start-time comparison is useful but does not establish the claimed guarantee.

### 15. Detached descendants can retain an unbounded number of host threads

**Introduced here.** `language_server.rs:903–905, 1260–1295, 1312–1324, 1371–1373`

The reader threads perform blocking reads without a shutdown mechanism independent of pipe EOF. The watcher marks the server gone without joining them.

**Concrete input:** A server starts a separate-group child that inherits stdout and stderr, detaches before the next process scan, and then exits. Repeat Start again.

Each surviving child can retain two reader threads and their server state. `stop_all()` considers those servers gone.

The documentation acknowledges missed detached children. It does not account for the accumulating host threads.

### 16. The bar can revert to an obsolete running state after Turn off

**Introduced here.** `LanguageServer.tsx:126–128, 149–164, 382–386`

State responses are accepted by path alone. There is no ordering between state reads, switch responses and sync responses.

**Concrete input:** Hold a running `lspState()` response, complete Turn off, then release the older response.

**Reproduced:** The bar changed from off back to waiting, with Describe, Go to definition and Turn off visible again.

The same issue can restore obsolete diagnostic rows or overwrite a failure explanation.

### 17. Thirty-three active documents create a repeating eviction cycle

**Introduced here.** `language_server.rs:56, 1047–1053`, `LanguageServer.tsx:154–160, 188–190`

**Concrete input:** Open 33 workspace windows with different Rust files served by one server that returns diagnostics on each open.

The host evicts the oldest document. Its window observes the missing version and resubmits, evicting another window's document. Each resulting diagnostic event triggers the next recovery.

**Reproduced with the hook and a simulated 32-document host:** Eight successive change notifications generated eight additional syncs while the host remained at 32 documents.

The recovery behavior and the eviction policy need to agree on what happens at capacity.

## P3 — Additional correctness issues

| Finding | File and line | Concrete input | Introduced? |
|---|---|---|---|
| An incomplete audit pair permits launch | `language_server.rs:840–847`, `sidecar.rs:913–924` | Fail the `requested` audit insertion while allowing `decided`. The helper returns success and the server starts. | Yes for language servers. The helper's behavior predates this change. |
| A definition outside the project's own folder can open | `language_server.rs:714–729` | Return a definition in a registered Thread checkout. `confined_to_project` accepts it and `unwrap_or(real)` makes it openable. | Yes |
| Malformed protocol responses can become invented empty answers | `language_server.rs:1398–1408, 1531–1539, 1576–1577` | Return only the matching request ID, without `result` or `error`, or publish diagnostics without an array. The UI can claim no definition or no problems. | Yes |
| Diagnostic counts can be wrong | `language_server.rs:1561–1570, 1580–1597`, `LanguageServer.tsx:484–494` | Publish and pull the same error, or return 501 errors. The bar counts duplicates or reports only 500. | Yes |
| An agreed but idle server is described as starting | `LanguageServer.tsx:476–478` | Return `idle` while the sync operation waits behind another operation. No process has started. | Yes |
| Saved notifications can describe unsaved text | `MarkdownView.tsx:702–712`, `LanguageServer.tsx:131–139, 460–462`, `language_server.rs:1070` | Save `A`, type `B` while the save is pending, then complete the save. The hook can send `B` followed by `didSave` although disk contains `A`. | Yes |
| A failed watcher-thread creation leaves an unreaped child | `language_server.rs:885–893` | Exhaust thread creation immediately after a successful process spawn. The failure branch signals the group but has lost the child handle needed to reap it. | Yes |

## Checks that held up

- I found no lock-order cycle among `slots`, `inner` and `group`.
- The ordinary server arguments come from the closed table. I found no project configuration that changes those arguments directly.
- Ordinary hover and definition requests have a bounded wait. A newer request removes the older matching waiter, and late responses for removed IDs are ignored.
- The original process-group leader remains unreaped until after the final group signal.
- I found no direct HTML injection, automatic image fetching or automatic link following in the hover renderer.
- I found no direct loss of an editor draft introduced by the CodeMirror integration. The stale navigation and synchronization failures remain independently significant.

## Verification limits

I performed the source review and the controlled UI reproductions described above. I did not run the Rust integration suite, real installed language servers or the full repository verification suites. The Rust race and process findings are based on code paths and concrete interleavings, not observed live process failures.

I would require the consent blockers, document-version attribution, asynchronous lifecycle and process-cleanup findings to be addressed before merging.

**NO-GO**