# Review round 1: #133, Add refuses an id a held Thread was launched from

Run 2026-11-20 by the coordinating session: `codex exec --sandbox read-only --ephemeral -c model_reasoning_effort=high -o …` on `docs/superpowers/plans/2026-11-20-agent-add-review-brief.txt`, against commit `0c05d174`. The verdict below is the `-o` output, verbatim.

```text
I reviewed `0c05d174`. The guard blocks replacement once a Thread is registered under the same runtime ID. Two launch paths can still produce a running Thread whose adapter has been replaced, and the new refusal can block a Settings edit after the agent has exited.

### 1. When the refusal holds

- **P2 · Pre-existing · A Thread mid-launch can miss the guard.** Add `Helper`, start a Thread with an ACP agent that takes a few seconds to answer `initialize`, then add `HELPER` during that wait. The launch already holds the original adapter, but `AppState::threads` has no entry yet, so the second Add succeeds. Once the Thread registers, `thread_locations` reports `HELPER` for the session launched as `Helper`. The check and registry write also use separate locks, so registration can land between them. [Add guard](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/commands.rs:3811) · [Launch and registration](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/commands.rs:5194) · [Attribution](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/state.rs:1630)
- **P2 · Pre-existing · A Task preview can launch the old adapter after Add succeeds.** Through IPC, preview a Task with `Helper`, add `HELPER` while no Thread holds the ID, then submit the original preview ID with the same draft and project. The preview retains the original profile and adapter. `task_launch` uses that snapshot and registers it under `helper-acp`, whose registry entry now says `HELPER`. This sequence needs no race. Once a Task Thread is registered, it blocks subsequent Adds through the same guard as a composer Thread. [Preview snapshot](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/work.rs:5283) · [Preview validation](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/work.rs:4359) · [Task launch](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/work.rs:5572)

An exited session still blocks Add while its entry remains registered. Case and punctuation variants that produce the same slug are covered. For example, `My Helper` and `MY_HELPER` both use `my-helper-acp`. Unicode spellings that produce different slugs occupy different registry slots. The guard and registry both compare IDs exactly. [Slug](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/commands.rs:4092) · [Registry](/Users/quintinbotes/Projects/tervin-fix-threads/crates/agent-runtime/src/registry.rs:215)

### 2. Can the refusal block a command edit?

- **P2 · Introduced · An exited agent can block editing its command in Settings.** Reuse the #130 sequence. Let `Helper` exit unexpectedly, reload only the webview, visit Graph so it loads the Thread’s events, then open the Thread. The row retains `storedOnly`, which disables Deck Kill. The header hides End Thread, and the macOS menu omits the terminal row. Adding `Helper` with a corrected command still says to stop it. The stale entry and missing controls predate this commit. The Settings blocker is new. A full app restart clears it, and editing the profile’s `binary` or `args` in `agents.toml` can change future launches. [#130 review](/Users/quintinbotes/Projects/tervin-fix-threads/specs/fix-thread-issues/review-round1.md) · [Stored Thread open](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/lib/store.ts:8203) · [Deck Kill](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/surfaces/terminal/useThreads.ts:417)

### 3. Does the UI show the refusal?

Yes. The Add button and Enter in the command field use the same handler. It clears the previous result, then sends the rejected IPC error’s `message` to the toast. The form keeps the entered name and command, and the success text is set only when the call resolves. [Settings handler](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/surfaces/settings/agents.tsx:1058) · [Error formatting](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/lib/store.ts:8821)

### 4. Other findings

- **P2 · Pre-existing · Config reload can replace a held ACP adapter.** While `Helper` is running, add a valid `[[endpoint]]` with `id = "helper-acp"` and a different name to `agents.toml`. Reload registers that endpoint over the ACP adapter. Settings’ model Add has the same replacement behavior for two endpoint names that reduce to the same `-model` ID. [Config reload](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/config_watch.rs:235) · [Endpoint registration](/Users/quintinbotes/Projects/tervin-fix-threads/crates/agent-runtime/src/registry.rs:174)
- **P2 · Pre-existing · A failed profile save can still replace the adapter.** With `Helper` configured and no held Thread, make the directory containing `agents.toml` unwritable and add `HELPER`. Add replaces the in-memory adapter before the save returns `save_profiles`, leaving the old profile paired with the replacement adapter. [Add write order](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/commands.rs:3829) · [Profile writer](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-core/src/paths.rs:207)
- **P3 · New test coverage gap.** The regression test uses a real ACP child and manually inserts and removes the registry entry. It covers the registered case, while the launch timing, Task preview, and dead-session UI paths remain untested. [Regression test](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/tests/added_acp_agents.rs:593)

I used the local issue write-up after GitHub retrieval failed. `git diff --check` passed. The read-only sandbox blocked the targeted Rust and UI tests before either ran.

**NO-GO**
```
