# Wave 1 code review, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-wave1-code-review-brief-round2.txt` (codex-cli 0.169.0; 246,971 tokens) against bd00ac41 on wave-1-build. The final answer is recorded below unedited.

```

**NO-GO.** All six original reproducers are closed by source inspection, but two additional containment gaps remain.

I changed no files. I attempted the regression runs, but Cargo’s build lock and Vitest’s temporary-directory creation were denied by the read-only sandbox; **no tests executed**. The results below are source-level replays, not runtime observations. `git diff --check` passed.

| Round 1 finding | Status | Evidence against its original input |
|---|---|---|
| **1. Saved defaults bypassed** | **CLOSED** | Saving Container, then previewing without a modal tier now reads the captured project’s defaults through [launch_isolation](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:3807). With no saved image, it refuses; it cannot silently launch Worktree. The new `AppState` regressions cover saved consent, mounts and another project’s cached image. |
| **2. ACP host terminal** | **CLOSED** | The original `terminal/create` message now returns `CONTAINED_TERMINAL` before Rules or spawning. Initialization advertises `terminal: false`. See [the refusal](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/acp/mod.rs:2109). The broader file-method claim is unsafe; see N1 below. |
| **3. Defaults symlink overwrite** | **CLOSED** | With `isolation.toml → notes.toml`, `whole` refuses the read, so saving returns `defaults_unsaved` without replacing `notes.toml`. The regression uses that input. Record-directory handling still has a separate gap; see N2. |
| **4. Stale Settings fields** | **CLOSED** | Switching A→B clears the section during rendering, reloads it and invalidates earlier replies. Saving names the displayed project. The host refuses stale A fields while B is open. See [section scoping](/Users/quintinbotes/Projects/tervin-wave1-build/ui/src/surfaces/settings/isolation.tsx:34). |
| **5. Stop followed by unreleasable cleanup** | **CLOSED** | Stop now calls [stop_confirmed](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:1193), removes the record after confirmed shutdown, or hands failed removal to the reaper once the recorded client is gone. The reaper’s confirmation lets the next Stop or Approve bypass the session’s sticky removal error. |
| **6. Reject before shutdown** | **CLOSED** | Reject now shares Approve’s initial shutdown step, before quarantine and persistence. A failed cleanup returns `verdict_stop` and records no Reject. See [give_verdict](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:1426). |

The finding 4 IPC change is sound for the stated stale-window input. [save_project_defaults](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:5016) compares `expected_project` against a captured host root, then passes **that host root** to saving. The supplied value cannot select a destination. An A save processed while the host is already on B returns `project_moved`, even before the window hears about B. If the host moves after that comparison, the operation remains bound to captured A; it cannot redirect into B.

For finding 1, I found no route to an image this project did not save and pin. [Image selection](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/isolation_defaults.rs:187) requires the saved tag to match the probe request and the saved ID to match its answer. Shared tags work only when the project’s own pin matches. A pre-save probe with another ID refuses. Submission runs the retained Plan’s ID and mounts; later defaults do not replace the previewed configuration. Dockerfile consent is checked when composing that preview. A tag moving after the probe does not substitute its new image: the retained ID still runs.

I found no other ACP request handler that directly starts a process after `terminal/create` is blocked. Other terminal methods operate on that connection’s terminal map, and unknown methods are refused. However, the file methods do not provide the claimed confinement under mutation:

1. **N1 — P1: ACP file writes can escape the container’s mounts while approval is pending.**  
   [acp/mod.rs:2032](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/acp/mod.rs:2032), [acp/mod.rs:2088](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/acp/mod.rs:2088).

   **Input:** A Container session has its checkout mounted read-write, with an ordinary file `W/pivot`. Configure Rules to require approval for `fs/write_text_file`, then send:

   ```json
   {"jsonrpc":"2.0","id":101,"method":"fs/write_text_file","params":{"sessionId":"s1","path":"W/pivot","content":"replaced\n"}}
   ```

   Here `W` is the session’s canonical checkout path. After the approval appears, the agent uses its own tools inside the container to replace `W/pivot` with a symlink to `/Users/owner/notes.txt`, an existing host file outside every mount. Then approve.

   **Result:** Resolution already accepted the ordinary file. After awaiting Rules, `std::fs::write` follows the replacement symlink and overwrites the host’s `notes.txt`. The container needs no access to that target to create the symlink. Tervin reports the write as allowed and completed, rather than refusing the escape.

   This is newly identified in the unchanged file code that answer 2 explicitly retained. Reads have the same pathname reopening problem, though without the long approval window.

   **Required:** Confine the actual filesystem operations through checked descriptors, including ancestor handling; merely resolving again after approval leaves another race. Add a real-pipe regression that pauses approval, swaps the symlink and verifies the outside file remains unchanged.

2. **N2 — P2: Direct record reads and cleanup still follow a linked records directory.**  
   [paths.rs:400](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-core/src/paths.rs:400), [isolation.rs:1373](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/isolation.rs:1373), [work.rs:1212](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:1212).

   **Input:** After launching Task T’s container Thread H, move `config_dir()/containers` aside and replace it with a symlink to `/Users/owner/records-archive`. That archive contains a regular file named `T.H.toml`. Call `thread_stop({"threadId":H})`, with Docker confirming removal.

   **Result:** The new Stop path calls `forget`, whose pathname-based removal deletes `/Users/owner/records-archive/T.H.toml`. It does so before any quarantine listing can reject the directory link. On failed shutdown, `take_after_failed_stop` similarly reads a valid archived record through that directory: `O_NOFOLLOW` protects only the final filename.

   **Required:** Apply the checked-directory boundary to direct reads, listing and removal, using descriptor-relative operations. Add regressions for a linked records directory on both successful Stop and failed-stop handoff.

For the remaining writer questions: the temporary file is private and fully written and synced before rename, so I found no partial destination replacement. Group/other permissions are not widened. Owner permissions can widen: an existing directory is forced to `0700`, and replacing a `0400` destination can produce `0600`. Trusting the owner-selected `base` is appropriate. It does not defend against a same-account process moving an already-open directory outside that base; subsequent descriptor operations follow the moved directory, the same class of residual described for Wave 0.

Apart from these filesystem gaps, I found no new release-before-cleanup path. Failed cleanup retains registration and checkout; failed-stop handoff requires `ClientState::Gone`; confirmed reaper cleanup permits recovery without restarting. **Live Send back intentionally can record a verdict while its container remains running**, because it continues the Thread and retains the claim. Approve, Reject and releasing Send back require cleanup first.

The diff changes no other IPC command signature, SQLite schema, rules-engine file or shell-integration hook. I found no new `Supported` promotion based on configuration, scripted Docker or the peer. The stand-ins are identified as such. The new documentation’s ancestor-link refusal claim is nevertheless too broad because of N2.

**Before merging:** fix N1 and N2, add the concrete regressions above, and run them successfully. Keep A1’s cleanup ordering and A3’s storage design.
```
