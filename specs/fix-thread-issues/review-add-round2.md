# Review round 2: #133, Add refused only by a held session that can still run

Run 2026-11-20 by the coordinating session on `docs/superpowers/plans/2026-11-20-agent-add-review-brief-round2.txt`, against `46e5b926`. Verbatim `-o` output below.

Outcome: NO-GO. Under the owner's rule (take a non-converging change out rather than add mechanism), #133's change is reverted on this branch; #133 stays open with both rounds' findings.

```text
**1. The original exited-agent P2 is closed.** Once ACP observes the exit and clears `running`, the stale registration alone no longer blocks the Settings edit. [Add guard](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/commands.rs:3814)

- **P2 · A completed ACP turn can still leave Settings blocked with no Stop control.** Start a non-Task Thread with `Helper`, let it return `end_turn` and stay open for another prompt, then reload only the webview. Visit Graph to load the events before opening the Thread. The row keeps `storedOnly: true` and `info: null`. Deck Kill is disabled, the header hides End Thread, and the macOS menu omits the completed row. Adding `Helper` with a corrected command still returns `agent_in_use`. The missing controls predate #133. The Settings lockout remains. Reloading the webview again and opening the Thread before Graph loads its events can restore Deck Kill. [ACP turn completion](/Users/quintinbotes/Projects/tervin-fix-threads/crates/agent-runtime/src/acp/normalize.rs:632) · [Stored Thread open](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/lib/store.ts:8203) · [Deck Kill](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/surfaces/terminal/useThreads.ts:435) · [End Thread](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/components/ThreadPanel.tsx:975) · [macOS menu](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/macos.rs:1240)

**2. Yes, Add can replace the adapter while the ACP child is still alive.**

- **P2 · ACP can clear both flags before process exit.** Start `Helper` with an ACP agent that completes the handshake, waits for a prompt, then closes stdout and continues running. Once Tervin reads EOF, add `HELPER` with a different command. The reader has cleared `running`, so both checks are false while the old child is alive and registered. `46e5b926` allows the replacement. `0c05d174` refused it. A Task Stop creates another window because shutdown clears the flag before waiting for the child, and registration stays in place until that wait succeeds. Fresh prompts return `SessionEnded` once the flag is false. [ACP reader](/Users/quintinbotes/Projects/tervin-fix-threads/crates/agent-runtime/src/acp/mod.rs:442) · [Prompt check](/Users/quintinbotes/Projects/tervin-fix-threads/crates/agent-runtime/src/acp/mod.rs:1323) · [Shutdown and reaping](/Users/quintinbotes/Projects/tervin-fix-threads/crates/agent-runtime/src/acp/mod.rs:1571) · [Task Stop](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/work.rs:1939)

**3. Other findings**

- **P2 · A successful Add can relabel an exited Thread.** Run `Helper` in a shared checkout, let the process exit without stopping the Thread, then add `HELPER`. The Agents row reads the replacement profile name for the old Thread. An external change to a watched file can also name `HELPER` as a possible writer. The file watcher already treated a retained registration as running before this change. The replacement name is newly reachable relative to `0c05d174`. [Agents row](/Users/quintinbotes/Projects/tervin-fix-threads/ui/src/surfaces/agents/useAgents.ts:536) · [Thread locations](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/state.rs:1630) · [File attribution](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/open_files.rs:533)
- **P2 · Pre-existing · A saved endpoint can undo a successful Add on restart.** Configure a model endpoint in `agents.toml` with `id = "helper-acp"`, then add `Helper` with no held Thread. Add saves the ACP profile and preserves the endpoint. At restart, the endpoint is applied after the ACP adapter and takes the same registry slot. [Add save](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/commands.rs:3830) · [Startup order](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/src/state.rs:1405)
- **P3 · The regression test checks flag clearing.** It calls `shutdown()`, which clears `running` before reaping. The test leaves spontaneous exit and the Settings recovery path untested. [Regression test](/Users/quintinbotes/Projects/tervin-fix-threads/crates/tervin-app/tests/added_acp_agents.rs:662)

The commit’s `git diff --check`, ESLint, and both TypeScript checks passed. The read-only sandbox blocked Cargo and Vitest before test assertions ran.

**NO-GO**
```
