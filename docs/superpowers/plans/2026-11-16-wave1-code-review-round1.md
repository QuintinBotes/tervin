# Wave 1 code review, round 1

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-wave1-code-review-brief.txt` (codex-cli 0.169.0; 310,664 tokens) against ecec2a7 on wave-1-build. The final answer is recorded below unedited.

```

**NO-GO for merging.** Six findings follow. This was a source review; I changed no files and ran no tests or Docker scenarios.

1. **P1 — Saved isolation defaults never reach production launches.**  
   [work.rs:4705](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:4705), [work.rs:4851](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:4851).

   **Input:** Save `{"draft":{"defaultTier":"container","image":null,"imageSource":null,"extraMounts":[],"consentedDigest":null}}`, then preview an ordinary Worktree Task without an explicit `draft.isolation`.

   **Result:** Settings reports the saved Container default, but `LaunchIsolation.defaults` remains `Absent`: nothing assigns the file’s contents to it. The preview selects Worktree and submission launches directly on the host. Saved image pins, Dockerfile consent checks and extra mounts are likewise bypassed. A cached probe image can also carry across projects through `container_plan`’s fallback.

   **Required:** Load defaults for the captured project during launch preparation. Bind cached image answers to that project’s saved selection; refuse another project’s cached image. Test the production state-to-preview path—the existing defaults fixture supplies the missing value itself.

2. **P1 — Containerized ACP agents can execute commands on the host.**  
   [acp/mod.rs:476](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/acp/mod.rs:476), [acp/mod.rs:2198](/Users/quintinbotes/Projects/tervin-wave1-build/crates/agent-runtime/src/acp/mod.rs:2198).

   **Input:** Launch an ACP profile in Container with no extra mounts. After initialization, its peer sends:
   ```json
   {"jsonrpc":"2.0","id":100,"method":"terminal/create","params":{"sessionId":"s1","command":"/usr/bin/touch","args":["/tmp/tervin-outside-marker"]}}
   ```
   Let Tervin Rules allow that command.

   **Result:** Tervin advertises `terminal: true` and spawns `/usr/bin/touch` directly on the host. The marker appears in the host’s `/tmp`, outside the previewed mounts. Rules approval does not preserve the selected containment.

   **Required:** Execute ACP terminal requests within the selected isolation, or advertise no terminal capability and actively refuse those requests for container sessions.

3. **P2 — The defaults writer follows links outside the config directory.**  
   [paths.rs:214](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-core/src/paths.rs:214), [isolation_defaults.rs:140](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/isolation_defaults.rs:140).

   **Input:** `config_dir()/isolation.toml` is a symlink to an existing `/Users/owner/notes.toml` containing valid TOML. Call the save from finding 1.

   **Result:** The reader accepts the target’s TOML; `write_private` canonicalizes the link and renames the replacement over `notes.toml`, outside the config directory. It overwrites a file Tervin did not create.

   **Required:** Use a confined writer that refuses destination and ancestor symlinks for isolation defaults and container records. Preserving dotfile links in the generic writer cannot enforce this boundary.

4. **P2 — Settings can overwrite another project with stale fields.**  
   [isolation.tsx:47](/Users/quintinbotes/Projects/tervin-wave1-build/ui/src/surfaces/settings/isolation.tsx:47), [work.rs:4972](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:4972).

   **Input:** Open Isolation Settings for project A, whose saved tier is Worktree. Switch to project B, whose saved tier is gVisor, while Settings remains open; press Save.

   **Result:** The section’s mount-only effect leaves A’s fields displayed. Save derives its destination from the host’s current root, B, and overwrites B’s defaults with A’s values—including any retained mounts.

   **Required:** Reset and reload the section on project switches, discard late replies, and validate an expected-project token at save time without using that token as a writable path.

5. **P2 — Completed container sessions never hand their records to cleanup.**  
   [work.rs:1542](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:1542), [containers.rs:225](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/containers.rs:225).

   **Input:** Successfully launch container Task T. Call `thread_stop({"threadId":…})`; Docker removal succeeds. Then call `task_verdict({"taskId":T,"verdict":"approve","note":null})`.

   **Result:** Stop removes the Thread registration but retains its uncleaned record. Approve refuses with `container_unconfirmed`. The reaper skips the record because this process owns it and never called `hand`. Similarly, removal failure after a successful launch gets no scheduled retry.

   **Required:** Clear records after confirmed session shutdown and hand failed cleanup to the reaper. Cover successful Stop followed by Approve, and temporary removal failure followed by recovery, while Tervin remains running.

6. **P2 — Reject checks quarantine before stopping the session it must stop.**  
   [work.rs:1394](/Users/quintinbotes/Projects/tervin-wave1-build/crates/tervin-app/src/work.rs:1394).

   **Input:** A container Task is in Review with its ACP session still alive. Submit `task_verdict({"taskId":T,"verdict":"reject","note":"Changes declined"})`.

   **Result:** Reject skips the initial shutdown branch, encounters its live container record, and returns `container_unconfirmed`. Its later shutdown branch is unreachable.

   **Required:** Stop Reject’s session and confirm cleanup before quarantine and verdict persistence, preserving the refusal when cleanup fails.

For the remaining questions: I found no new provider-key leak or automatic provider Test request. `providers_status` reads cached data; provider requests use fixed routes, reject redirects and disable proxies. `isolation_probe`’s `read` action starts no container; `check_image` explicitly starts version/observation containers. Effort validation covers Board preview/submit, composer, handoff and resume; ctl currently has no structured launch verb. I found no additional new capability promotion based solely on configuration or undisclosed stand-ins.

UUID temporary names address simultaneous-writer collisions, and destination replacement is atomic. Crashes can leave private temporary files; two processes can lose each other’s concurrent defaults updates under A3’s explicitly accepted whole-file last-writer-wins behavior.

**Before merge, fix findings 1–6 and add the stated integration regressions.**
```
