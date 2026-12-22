# NO-GO

The ordinary case works. A login shell asked for a missing absolute directory gets an existing project root, and the same string reaches the PTY, Block builder and IPC response. The change leaves the daemon protocol intact.

There are correctness gaps outside the race acknowledged in the plan. The most important are relative paths across the daemon boundary, the Task worktree fallback, and the handling of early OSC 7 events.

## Findings

### P2 — The host and daemon can resolve different directories

**Introduced, with a pre-existing underlying problem.** `crates/tervin-app/src/commands.rs:382–390,416`, `crates/terminal-core/src/daemon/protocol.rs:303,318`, `crates/tervin-app/src/daemon.rs:742–775`

Start the daemon in `/tmp/daemon` and the app in `/tmp/app`. Give a login-shell profile `cwd = "src"`, with `/tmp/daemon/src` present and `/tmp/app/src` absent.

Previously the daemon started the shell in `/tmp/daemon/src`. The new host check declares `src` missing and substitutes the project root. A previously working profile changes behaviour.

The reverse case is also wrong. If only `/tmp/app/src` exists, the host returns `started_in: null`, the daemon silently chooses home, and the pane and Block builder retain `src`. That discrepancy predates this change.

There is also a **false positive `started_in`**. A relative project root such as `repo` is accepted and stored verbatim by `commands.rs:12438–12446,12539–12541`. If only `/tmp/app/repo` exists, requesting `/gone` produces `started_in.cwd = "repo"` while the daemon starts the shell in home.

Resolve the directory against an explicitly chosen base before crossing the process boundary, including the fallback directories. Define the compatibility decision for existing relative profiles.

### P2 — A Task terminal can now open in the person's checkout

**Introduced regression over a pre-existing validation gap.** `ui/src/lib/store.ts:6958–7007`, `crates/tervin-app/src/commands.rs:10829–10832,415–421`

Replace a Task's `/tmp/worktrees/task-42` directory with a regular file before pressing **Open terminal**.

`fsListDir` can return `read_dir` or `outside_project`. The window refuses only `no_such_path`, so it proceeds. The new fallback starts the login shell in the main project checkout under the pinned Task title. A subsequent press finds the same tab by its original worktree path.

Previously this opened a shell in home, which was already wrong. The change makes the wrong destination the working checkout. Deleting the worktree after the preliminary listing but before `pty_spawn` produces the same result.

This violates `specs/051-pane-layouts/spec.md:212`. A Task-specific launch needs to refuse an unavailable worktree rather than inherit the general shell fallback.

### P2 — A committed layout can fall back into an unrelated project

**Introduced destination change.** `crates/tervin-app/src/commands.rs:416`, `ui/src/lib/layouts.ts:735–740`, `ui/src/surfaces/terminal/TerminalSurface.tsx:124–125`

Open a two-tab committed layout in `/repos/a`. Its second tab specifies `/repos/a/src` and a stored command. Leave that tab unvisited, switch to `/repos/b`, and remove or rename `/repos/a`. Now visit the second tab.

The tab mounts for the first time. The host consults the current process-wide project root and starts its shell in `/repos/b`. The command from project A remains available to be typed there.

Previously the missing directory fell back to home. This is a new cross-project destination, and the interval can be arbitrarily long because unopened tabs have no mounted terminal. No command is automatically executed.

The fallback needs to respect the reviewed project's identity. If it is unavailable, the window should explain that before offering the stored command in another checkout.

### P2 — An early OSC 7 report is discarded before the new guard can protect it

**Pre-existing event-ordering defect, with a new incorrect correction path and a misleading new test.** `ui/src/components/TerminalPane.tsx:4716–4718,4735–4739,5446–5450`, `ui/src/app.panecwd.dom.test.tsx:114–117,284–304`

Request `/gone`, with fallback `/repo`. Have the shell's startup file change to `/other` and emit OSC 7 before the spawn promise resolves.

The actual listener compares the event's backend ID with `handles.backendPaneId`, which is still null. It drops the event. The response then finds the original requested cwd unchanged and installs `/repo`.

The shell is now in `/other`, and the pane says `/repo` until another report arrives. The test passes because `reportCwd` calls `setPaneCwd` directly, bypassing the listener that loses the event.

The consequence extends beyond the header. Subsequent splits and unpinned Thread launches use the wrong directory, and the focused pane drives project following (`store.ts:5119–5122,9729–9740`, `useComposer.ts:820`).

Buffer or correlate early directory reports with the eventual backend ID. Exercise the real event listener in the test.

### P2 — Closing a pane during spawn leaves an unowned shell and now raises a stale notice

**Pre-existing session leak, introduced notice regression.** `ui/src/components/TerminalPane.tsx:4716–4739,6201–6215`

Split into `/gone`, then close the new pane while the daemon is still answering.

Cleanup sees no backend ID, so it cannot close the PTY. When the promise resolves, the callback assigns the ID to the disposed handle. The missing pane record prevents the cwd update, but `pushNotice` still announces the fallback. The shell can remain alive without a window owning it.

A successful response for a disposed handle should close the returned backend session and stop processing. Preserve the existing move distinction at lines 6186–6198, where the handle deliberately remains live.

### P2 — A profile's effective home and the host's fallback home disagree

**Introduced behavioural change.** `crates/tervin-app/src/commands.rs:385–390,416,435`, `crates/terminal-core/src/pty.rs:773–775`

Use a login-shell profile with `cwd = "/gone"` and `HOME=/tmp/profile-home`. Remove the project root while keeping both `/tmp/profile-home` and the account home available.

Previously portable-pty used `/tmp/profile-home`. The new helper selects the account home returned by `dirs::home_dir()`, then passes that as an explicit cwd. The shell starts there despite having `HOME=/tmp/profile-home`.

The response accurately describes this changed destination, but the plan's assertion that home is where the child would have landed anyway is false. If neither host candidate exists, the helper can instead return `None` and portable-pty can successfully start in the profile's home without any notice.

Use the effective child environment when deciding the home fallback.

### P2 — An existing but inaccessible fallback root can turn a successful spawn into a failure

**Introduced regression.** `crates/tervin-app/src/commands.rs:385–390,530–554`

With an existing home, make the open project root a directory the current user can stat but cannot enter. Request `/gone`.

`is_dir()` accepts the root. Portable-pty accepts it too, and the child's directory change fails with a permission error. Previously the missing requested directory took the shell to accessible home.

The failed spawn also leaves the already-inserted `PaneState` behind, a pre-existing cleanup defect at lines 530–554.

### P3 — The quick terminal cannot display the new fallback notice

**Introduced edge case.** `ui/src/quick.tsx:53–62,80–89`, `ui/src/components/TerminalPane.tsx:4739`

Remove the home directory returned by `environment()` before the quick terminal starts, with an existing workspace project root.

The quick terminal opens in that project. Its store receives the sentence, but this window mounts no `ToastHost` and has no visible notice rail. The user receives no explanation. This also qualifies the home-directory promise in `docs/ARCHITECTURE.md:3717`.

### P3 — Empty cwd strings produce an incomplete explanation

**Introduced.** `crates/tervin-app/src/commands.rs:382,392–394`, `ui/src/lib/store.ts:8419`

Manually configure a terminal profile with `cwd = ""` and launch it from the palette. The profile parser accepts it, and the explicit launch path preserves the empty string.

`Path::new("").is_dir()` is false. The notice begins with **“ is not a directory on this machine…”**. Previously portable-pty chose home. The default-profile and restore paths already treat empty strings as absent, so the routes disagree.

Normalize empty cwd input consistently or give it an explicit explanation.

### P3 — The fallback notice can misrepresent a directory's spelling

**Introduced.** `crates/tervin-app/src/commands.rs:392–394`, `ui/src/shell/ToastHost.tsx:146–153`, `ui/src/design/tervin/Toast.tsx:56–60`

Request a missing directory named `/repo/a  b` with two spaces, or one containing a bidirectional formatting character.

The notice interpolates the raw path into ordinary text. Whitespace can collapse, and formatting characters can affect the surrounding sentence. The committed-layout review already has machinery for rendering these names faithfully. The fallback sentence loses that protection.

### P3 — The documentation and committed-layout review disagree with the implementation

**Introduced inconsistency.** `SECURITY.md:845–851`, `docs/ARCHITECTURE.md:2320–2324`, `specs/051-pane-layouts/spec.md:5,238`, `specs/051-pane-layouts/tasks.md:23–30`, `specs/051-pane-layouts/plan.md:127`, `ui/src/components/WorkspaceDirectory.tsx:735–736`

Remove both the reviewed directory and the project root before `start_elsewhere` runs. The implementation can select home **with a notice**. The updated security and architecture documents describe home only as the silent race outcome.

The review screen still says a removed directory is not checked again. The new host performs an existence/type check, although it does not repeat containment validation. The spec status still lists T008 as unbuilt, and the opening follow-up in `tasks.md` still describes the old unconditional home fallback.

There is another race wording issue. If the requested directory is missing, the helper selects the project root, and that root disappears before portable-pty checks it, the window announces the project root even though the child lands in home. The documents describe this as silent.

### P3 — The tests establish less than their names suggest

**Introduced test gaps.** `crates/tervin-app/tests/spawn_into_a_gone_directory.rs:107–154`, `ui/src/app.panecwd.dom.test.tsx:261–304`

- The Rust test checks the helper, then manually passes its result to a real `/bin/sh` PTY. It would still pass if `pty_spawn` stopped applying the helper, used the original cwd for its Block builder, or omitted the response field.
- The split test supplies the expected response itself. It checks notice text and store state, but never checks the second request's cwd, rendered header, or a subsequent split.
- The OSC 7 test bypasses the ID matching that determines whether a report reaches the store.
- The original observation test at Rust lines 97–100 uses substring matching. A printed path beneath the expected home could satisfy it. This last weakness is **pre-existing**.

The Rust test's introductory comment is candid about its boundary. Extracting the actual request-to-config decision into a testable function would let the test cover considerably more of the implementation without an `AppHandle`.

## What checked out

I inspected the locally installed **portable-pty 0.9.0** source, particularly `src/cmdbuilder.rs:498–507,526,560–575`. On Unix it filters the supplied cwd through `is_dir()`, otherwise uses the builder's `HOME` or account lookup, and calls `current_dir`. The daemon forwards the cwd unchanged and uses the same PTY implementation.

| Caller or behaviour | Assessment |
|---|---|
| Split, new pane, new tab, duplicate | Correct for ordinary absolute paths and an accessible fallback root. |
| Restore and reopen | Fresh login shells use the new path. Successful supervisor reattachment bypasses spawning as intended. |
| Restart after exit or supervisor loss | Reads the current pane record. The early-event and close races still apply. |
| Explicit programs, SSH and ordinary tmux | Existing behaviour preserved, including silent home fallback for a missing cwd. Explicit `/bin/zsh` profiles are also excluded by design. |
| tmux control mode | Separate route, unaffected. |
| Pane moved before response | The retained handle and stable UI pane ID make the correction work. |
| OSC 7 after response | Correctly supersedes the fallback. |
| Background pane correction | Does not move the focused project's root. |
| Focused pane correction | Flows through the existing project follower, header, subsequent splits and default Thread directory. |

**Recommendation:** Hold the change until the daemon path semantics, caller-specific fallback rules and early-event handling are addressed.

Read-only review of `git diff feat-small-remainders-b...HEAD` and related source. No edits, builds or tests were run.