**NO-GO.** I found regressions in all three commits, including paths that can start an agent without a press, run a command in the wrong directory, and delay an unrelated pane’s exit notification.

I reviewed the three commits against their merge base, `7507e112`, including the surrounding restore, PTY, profile-loading and daemon code.

## P1 — Must fix

### 1. A fallback shell handed back by the daemon becomes the saved program — Introduced by #489

[session.ts:687–704](ui/src/lib/session.ts#L687) · [store.ts:6151–6156](ui/src/lib/store.ts#L6151) · [TerminalPane.tsx:4799](ui/src/components/TerminalPane.tsx#L4799)

**Trigger:** Restore `ssh -F ./config box` from `/work/blue` during an outage. The daemon keeps the fallback local shell alive. Restart with a healthy catalog, receive that shell back, then `cd /work/green` and save. Finally, restart without a live handback.

**Expected:** The handed-back shell remains a local shell. A subsequent SSH launch uses `/work/blue/config`.

**Actual:** `planRestore` promotes the held command to `program` before knowing whether attachment succeeds. The live local shell now carries `program: "ssh"`. Its original `launchCwd` is gone, so the subsequent save records `/work/green`. The next cold restore can use a different SSH configuration and reach a different host.

I reproduced the directory change through the snapshot and planner functions. The base keeps the command held.

**Fix:** Retain the held command and its original directory until attachment has failed and the program is actually going to start.

### 2. A missing directory silently redirects a released command — Introduced by #489

[session.ts:689–699](ui/src/lib/session.ts#L689) · [pty.rs:714](crates/terminal-core/src/pty.rs#L714)

**Trigger:** Hold `make test` in `/work/blue` during an outage. Remove that worktree. Restore with a healthy catalog and a `Makefile` containing a `test` target in the user's home directory.

**Expected:** Keep the command held and explain that its directory is unavailable.

**Actual:** The planner releases `make test`. The pinned `portable-pty` 0.9.0 implementation, `cmdbuilder.rs:501–507`, substitutes home when the requested directory is missing. The wrong project's recipe runs automatically.

The directory substitution predates this diff. Automatically releasing the previously held command into it is new.

### 3. Damaged snapshot data can become an executable command — Introduced by #489

[session.ts:453–483](ui/src/lib/session.ts#L453) · [session.ts:534–540](ui/src/lib/session.ts#L534) · [session.ts:688–698](ui/src/lib/session.ts#L688)

Three concrete inputs expose the same design problem.

| Input | Actual result |
|---|---|
| `{"program":"make","args":"test"}` during an outage | The reader discards the malformed arguments. A healthy restart runs bare `make`, potentially invoking a different target. |
| `make clean` with `env: [["MAKEFLAGS","-n",null]]` during an outage | The malformed environment entry disappears. The later restore executes the recipe without the dry-run setting. |
| An `unasked` `reviewer` command with `agentSession: {runtimeId:"codex",sessionId:"-id"}` | The invalid session token removes the evidence of an observed agent. A catalog omitting `reviewer` permits automatic execution. |

**Expected:** A damaged execution record remains ineligible for automatic release, even when its pane and layout are recoverable.

I reproduced all three through the reader and planner. The forgiving reader predates the diff. Granting automatic execution eligibility after that reader has discarded information is new.

### 4. An unvisited tab can launch a newly registered agent — Introduced on the #489 retry path

[store.ts:6120–6133](ui/src/lib/store.ts#L6120) · [TerminalSurface.tsx:124](ui/src/surfaces/terminal/TerminalSurface.tsx#L124) · [TerminalPane.tsx:4609](ui/src/components/TerminalPane.tsx#L4609)

**Trigger:** Restore an `unasked` `/opt/agents/reviewer` in the second tab. The startup catalog omits `reviewer`. Register that exact executable as an agent before selecting the tab.

**Expected:** The program stays held when the pane is first started.

**Actual:** The startup verdict has already converted it to `program`. Selecting the tab mounts it and starts the now-registered agent without another check or a press authorizing that command.

Ordinary saved programs already have this problem. This diff extends it to previously held commands.

### 5. Holding a program can execute an agent through the fallback shell's environment — Newly reachable through #484

[session.ts:699](ui/src/lib/session.ts#L699) · [TerminalPane.tsx:4640–4655](ui/src/components/TerminalPane.tsx#L4640) · [commands.rs:372–387](crates/tervin-app/src/commands.rs#L372)

**Trigger:** Use Bash as the login shell. Save `/usr/bin/printf` with argument `"claude\\n"` and environment `PROMPT_COMMAND=claude`. Use startup files that preserve `PROMPT_COMMAND`.

**Expected:** No agent starts without a press.

**Actual:** The new escape interpretation identifies `claude` in the format string and holds `printf`. The fallback Bash inherits `PROMPT_COMMAND` and runs Claude at its first prompt. Tervin's Bash hook explicitly chains the existing prompt command.

The environment forwarding is pre-existing. The base runs the harmless `printf` for this input. The new matcher routes it into the vulnerable fallback path. I verified Bash's behavior with a harmless marker command.

### 6. Mixed shell and `env -S` escapes still bypass detection — Pre-existing, unresolved by #484

[session.ts:608–631](ui/src/lib/session.ts#L608)

**Trigger:** Save `/bin/sh` with `-c` and this literal command text:

```sh
exec /usr/bin/env -S \claude\\_-p\\_status
```

**Expected:** Hold `claude -p status`.

**Actual:** The shell removes the first backslash and reduces each doubled backslash to one. `env -S` then reads the separators. The matcher applies either ordinary stripping or escape replacement to the entire original word. Neither interpretation matches `claude`.

Both revisions return `false`. I verified the actual shell and `env` splitting with `cat -n` substituted for the agent.

This is a concrete limitation of the two-interpretation heuristic, even without aliases, variables or external scripts.

## P2 — Correctness regressions

### 7. A released SSH connection loses its remote status — Introduced by #489

[session.ts:480](ui/src/lib/session.ts#L480) · [store.ts:7011](ui/src/lib/store.ts#L7011) · [TerminalPane.tsx:6625](ui/src/components/TerminalPane.tsx#L6625)

**Trigger:** Restore `ssh -t build-box` during an outage, allow the fallback shell to start, save, then cold-restore with a healthy catalog.

**Expected:** The newly started SSH pane is remote and offers Reconnect when it exits.

**Actual:** `markPaneLocal` correctly removed `remote` from the fallback shell. The reader infers remote status only from the top-level program, which is absent when parsing the held record. Promotion subsequently restores `program: "ssh"` without restoring `remote`.

The SSH transport label can consequently disagree with the remote-dependent project, repository and reconnect behavior. The new DOM test checks the spawn arguments but misses this state.

### 8. Local shell output can appear as SSH history — Introduced on release by #489

[store.ts:5892](ui/src/lib/store.ts#L5892) · [TerminalPane.tsx:4375](ui/src/components/TerminalPane.tsx#L4375) · [store.rs:2527](crates/block-engine/src/store.rs#L2527)

**Trigger:** Hold `ssh box`, work in the fallback local shell, save its screen, then cold-restore with a healthy answer.

**Expected:** The program identity check prevents local shell output from appearing as the previous SSH session's history.

**Actual:** The writer files the fallback shell's output under the held program `ssh`. The released SSH pane requests that same key, so the check succeeds and displays the local history.

The incorrect save identity predates the diff. Automatically replaying it above a newly launched SSH connection is new.

### 9. Backslash commands are held without any usable offer — Introduced for additional inputs by #484

[session.ts:612–615](ui/src/lib/session.ts#L612) · [session.ts:645–648](ui/src/lib/session.ts#L645) · [TerminalPane.tsx:4410–4428](ui/src/components/TerminalPane.tsx#L4410)

Two inputs demonstrate the problem.

- `/usr/bin/env` with `["-S","claude\\_-p"]` correctly gets held, but the command is never offered.
- `/usr/bin/printf` with `["claude\\n"]` was previously allowed. It now gets held despite containing only a format string, and is never offered either.

**Expected:** The first remains available through an explicit action. The second runs normally.

**Actual:** `heldCommandLine` rejects every backslash. The pane displays its generic explanation without supplying the command or an actionable offer. The command survives on disk but is effectively inaccessible through this workflow.

### 10. Reaping can delay another pane's `Exited` indefinitely — Introduced by #503

[server.rs:693–705](crates/terminal-core/src/daemon/server.rs#L693) · [registry.rs:79](crates/terminal-core/src/registry.rs#L79) · [pty.rs:813](crates/terminal-core/src/pty.rs#L813) · [pty.rs:921](crates/terminal-core/src/pty.rs#L921) · [pty.rs:1163](crates/terminal-core/src/pty.rs#L1163)

**Trigger:** Run pane B with:

```sh
exec sleep 60 </dev/null >/dev/null 2>&1
```

Once B's reader observes EOF and its pump enters `wait()`, let pane A exit normally.

**Expected:** A's subscribers promptly receive A's exit.

**Actual:** `registry.reap()` scans every session. B already reports `is_alive() == false` because its PTY reached EOF, although its child is still running. Dropping B waits for the child mutex that B's pump holds inside `wait()`. A cannot send `Exited` until B releases that lock.

I verified on this machine that redirecting the descriptors produces PTY EOF while the child remains alive. The global reap could already block. Moving it before the notification newly makes A's exit delivery depend on B's termination.

**Fix:** Remove the specific exiting session from the registry before announcing its exit. Release potentially blocking resources outside the registry lock and notification path.

### 11. An attach already in progress can still miss the exit — Pre-existing

[server.rs:542–577](crates/terminal-core/src/daemon/server.rs#L542) · [server.rs:677–705](crates/terminal-core/src/daemon/server.rs#L677)

**Trigger:** Pause an attach after it obtains the session and reads `alive: true`, before it obtains the backlog and subscribes. Let the child exit and its pump complete the new cleanup sequence. Resume the attach.

**Expected:** Either a live subscription with its replay and eventual exit, or a finished answer without a boundary.

**Actual:** The attach retains its cloned session reference. It can miss both the backlog and the subscriber notification, yet return `alive: true` and send `Replayed`. There is no subsequent exit for that subscriber.

The revised ordering fixes the narrower case of a fresh attach issued after hearing `Exited`, assuming no pane-ID reuse. It does not establish the stronger guarantee claimed by the new backlog-removal comment.

## P3 — Test coverage

### 12. The new daemon test can miss an erroneous boundary — Introduced by #503

[daemon_client.rs:799–845](crates/terminal-core/tests/daemon_client.rs#L799) · [client.rs:395–418](crates/terminal-core/src/daemon/client.rs#L395)

**Trigger:** An erroneous server returns `Panes(alive: false)` followed by `Replayed`, with the attaching thread waking before the second frame is delivered.

**Expected:** The regression test fails.

**Actual:** `DaemonClient::attach` removes the boundary callback when it receives the finished answer. The test can observe `false` even though the server sent a forbidden boundary.

A wire-level assertion or deterministic server-side test would establish the intended guarantee.

## Verification

- All **132 tests** in the three affected UI suites passed.
- TypeScript checking and `git diff --check` passed.
- I compared the actual snapshot, planner and matcher functions against the merge base using additional inputs.
- I found the unreadable-file and dangling-symlink handling correct, including the surrounding startup bootstrap logic. Positive agent matches and valid observed-agent sessions also correctly remove retry eligibility.
- I could not run the Rust tests because the workspace is read-only and the execution approval request failed. The daemon findings are based on source tracing and the independent PTY EOF experiment.

The key design change I recommend is to keep an unasked command separate from the running pane until a fresh spawn is necessary, then validate the complete command, directory and current agent verdict before releasing it. For the daemon, make session removal specific to the exiting pane.

**NO-GO**
---

## What was done with each finding (builder)

1. P1 handback: fixed (f-up commit #489). A released command keeps its held record beside it when the saved pane had a supervisor id; a successful attach puts the pane back to held, unasked, with its launch directory. Test `is_held_again_where_the_shell_it_was_held_in_is_handed_back`.
2. P1 missing directory: read as pre-existing. The record released is the one saved before the outage; a healthy launch would have run it in the same missing directory. Not fixed.
3. P1 damaged snapshot data: read as pre-existing for the same reason: the reader cleans the record at the outage launch exactly as it would at a healthy one, which would have run it.
4. P1 unvisited tab: Codex says ordinary saved programs already do this; a released command is an ordinary saved program again. Pre-existing.
5. P1 PROMPT_COMMAND through the fallback shell: pre-existing for every held pane (base holds `echo claude` with the same env). The false hold of `printf "claude\n"` that made it newly reachable is gone (escape reading only where `env` is named). Test `is false of /usr/bin/printf claude\n`.
6. P1 shell-then-env escapes: fixed (third reading). Test `is true of /bin/sh -c exec /usr/bin/env -S \claude\\_-p\\_status`.
7. P2 remote lost: fixed; a released ssh is remote. Test `runs it as the remote pane it was...` and the DOM test.
8. P2 shell output as ssh history: fixed; an unasked held pane's output is filed under no program. Asserted in `runs_again_at_a_launch_where_the_host_answers_after_one_where_it_could_not`.
9. P2 held without an offer: the env -S hold is what the issue asks for; heldCommandLine's refusal of backslashes is pre-existing. The printf false positive is gone (see 5).
10. P2 another pane's exit delayed: could not reproduce on macOS (the quiet pane reads alive in the daemon), fixed anyway: only the exiting pane is reaped before Exited, the global reap stays after it.
11. P2 attach in progress: pre-existing.
12. P3 test can miss a boundary: not done.
