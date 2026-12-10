Reviewed `d896e65d..24b63037`, including the focus-ring test commit that landed during the review. The TypeScript check passed. I compared the base blobs and ran read-only, in-memory probes of the restore planner, save queue, and toast action. I did not launch the app, run the full suites, change files, or start an agent.

### P1

1. **INTRODUCED — A live local shell can be presented as an SSH session.** Cold-restore `remote:true`, `ssh buildbox` while the catalog is unavailable. The daemon starts a local fallback shell. The next snapshot pairs `program:"ssh", remote:true` with **that local shell’s backend ID**. Restart the window with the catalog healthy and the daemon still holding the shell. Handback succeeds, the rail says SSH, and commands typed there run locally. My planner probe produced exactly that pairing. On the same input, the base started SSH on the first restore and saved the SSH process’s backend ID. [session.ts:365](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/session.ts:365) · [TerminalPane.tsx:4202](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/components/TerminalPane.tsx:4202) · [TerminalPane.tsx:6362](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/components/TerminalPane.tsx:6362)

2. **PRE-EXISTING — A valid `env` command still starts a turn without a press.** Save `/usr/bin/env` with the single argument `-Sclaude\_-p\_status`. The matcher returns `false`. The installed `env -S` reads `\_` as an argument separator, so the restore runs `claude -p status`. I verified the split with `printf` and the verdict with the actual matcher. The base also passed this argv directly to spawn. [session.ts:577](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/session.ts:577)

3. **PRE-EXISTING — An empty program name passes IPC validation.** Return `agent_programs:[""]` for a saved `claude status` pane without `agentSession`. The window accepts the catalog, the matcher returns `false`, and the saved prompt reaches Claude on restore. The base ran the same command unconditionally. Round 2’s `[null]` and `[]` inputs now both hold. [store.ts:5853](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/store.ts:5853) · [session.ts:579](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/session.ts:579)

4. **PRE-EXISTING — The remote transport check accepts a top-level local program.** Restore a live pane with `remote:true`, top-level `program:"/bin/zsh"`, `args:["-l"]`, and a healthy catalog. Lose the supervisor and press **New session**. `hostCommand` accepts the top-level program, `/bin/zsh -l` starts locally, and the pane remains marked remote. The base ran that same argv and kept the remote flag on this input. The round 2 input placed `/bin/zsh` in `heldCommand`, which HEAD correctly refuses. [TerminalPane.tsx:2050](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/components/TerminalPane.tsx:2050) · [TerminalPane.tsx:4309](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/components/TerminalPane.tsx:4309)

### P2

1. **INTRODUCED — A webview reload can lose the final layout save.** Start a checkpoint for pane A and keep its `scrollback_save` reply pending. Split off B, then reload before the layout debounce fires. The unload flush queues behind A’s reply. Destroying the old webview discards that queue, so the next window restores only A. With the reply held, my probe saw HEAD dispatch only `[A]`. The base dispatched `[A]` and then `[A,B]` from the flush before teardown. [store.ts:750](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/store.ts:750) · [App.tsx:1035](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/App.tsx:1035)

2. **INTRODUCED — An exiting offer still has an active Type it button.** Leave a held offer visible, exit its shell, and press **Type it** during the 200 ms exit animation. The button still invokes its action, and the handle still names the exited PTY. I reproduced the refused write to the old backend. If a replacement backend is installed during that interval, the same action resolves the pane ID to the replacement. Even before an exit notification, an IPC write rejection dismisses the offer because dispatch counts as success. The base also dispatched writes without awaiting them, but had no held-launch offer and did not dismiss an offer on dispatch. [Toast.tsx:63](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/design/tervin/Toast.tsx:63) · [TerminalPane.tsx:1695](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/components/TerminalPane.tsx:1695) · [TerminalPane.tsx:5467](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/components/TerminalPane.tsx:5467)

3. **INTRODUCED — A prompt containing an apostrophe still breaks in PowerShell.** Restore `claude` with `args:["-p","don't deploy"]`. **Type it** inserts `claude -p 'don'\''t deploy'`. PowerShell treats the backslash literally and waits for a closing quote when Return is pressed. The base supplied `don't deploy` as one argv element. Round 2’s spaced executable with no arguments now renders correctly. [session.ts:605](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/session.ts:605) · [filedrop.ts:115](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/filedrop.ts:115)

### Round 2 disposition

| Finding | Status | Result on the reported input |
|---|---|---|
| 1 | Closed | Both `env -Sclaude` and bare `reviewbot` with the full-path binary override are held. |
| 2 | Closed | The corrected on-disk profile contributes `reviewbot` before the watcher updates the cache. |
| 3 | Closed | Held `/bin/zsh -l` is refused before the backend ID is cleared. Reattach remains available. |
| 4 | Open, PRE-EXISTING P1, deliberately deferred | Start with Restore persisted off, switch on, and reject `settingsSet`. The window saves fresh output. The next launch reads off and clears it. The base swallowed the same rejection and performed the same clear. [store.ts:6873](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/store.ts:6873) · [store.ts:5604](/Users/quintinbotes/projects/tervin-fix-restore-left/ui/src/lib/store.ts:5604) |
| 5 | Closed | `[null]` and `[]` both hold the command and allow startup to finish. |
| 6 | Closed | On the specified **second cold restore**, SSH starts with `remote:true`. The live-handback case is P1 finding 1 above. |
| 7 | Closed | Releasing the held image chunk queues another checkpoint mark after xterm receives `BUILD DONE`. |
| 8 | Closed | A successful clear finishing after re-enable reports the deletion. The fresh save stays ordered behind it. |
| 9 | Closed | Stored `"7 "` produces an error before `scrollback_load` reads the ten-day-old body. |
| 10 | Open | Withdrawal starts an animation. The action remains callable during it, and PTY write success is still unconfirmed. |
| 11 | Closed | The specified no-argument executable renders as `env '/opt/tools/Review Assistant'`. |

NO-GO