# Round 5: review of the built Part A and set-status (2026-12-17)

One Codex review (gpt-6.3-astra, read-only, reasoning high) of `e896212e..acf93a59`. The brief is below the verdict. The verdict is recorded unedited; what was done with each finding is in replan-part-a.md's last section and in the commits that follow this one.

## Verdict

**NO-GO.** I found one P1, seven P2s and two P3s in the three-commit change.

I reviewed `e896212e..acf93a59` against the specification and revised plan. This was a read-only source review. `git diff --check` passed. I did not run the test suites or modify files.

## P1 — Access control

### 1. A watch permanently caches its original ancestry decision

**`crates/tervin-app/src/ctl.rs:1073`**, `ctl/watch.rs:179`

The event check is `traced || Mode::read(&store) == Mode::SameUser`. Once descent has been established, `traced` stays true for the entire subscription.

A watcher started in a pane can outlive the parent chain that qualified it. Subsequent events continue to arrive even when a fresh request from that process would be refused. Narrowing the mode does not change that result. Events include command text and approval information.

**Fix:** Revalidate the live peer and ancestry before delivering events under `spawned`, or terminate subscriptions when their qualifying ancestry can no longer be established. Perform that work outside the async worker. Add a regression test covering a watch whose ancestry changes after acknowledgement.

## P2 — Correctness and protected surfaces

### 2. Watch delivery blocks the socket's only async worker

**`crates/tervin-app/src/ctl.rs:1073`**, `ctl/watch.rs:179`

For a watcher admitted through `same-user`, every event calls `Mode::read` synchronously. `Store::kv_get` takes the SQLite connection mutex at `crates/block-engine/src/store.rs:3053`. The server has exactly one worker at `ctl.rs:738`.

A slow database operation coinciding with a block-finished event stalls unrelated connections, event delivery and approval timers.

**Fix:** Move the check into `spawn_blocking`, or maintain a coherently updated access-policy snapshot that the async worker can read without database I/O.

### 3. AppleScript admission can block the application event handler for seconds

**`crates/tervin-app/src/lib.rs:930–933`**, `state.rs:822–823`, `macos.rs:4086,4129`

Both scripting commands call admission synchronously from Cocoa's command handler. With daemon supervision, that opens a new connection, performs a handshake and requests a pane list. The handshake and list each have five-second patience budgets in `terminal-core/src/daemon/client.rs:98,124`.

A slow daemon during `new tab` can consequently stall application event processing for seconds. The socket implementation already moves this work off its runtime.

**Fix:** Capture the sender token, suspend the scripting command, perform admission and blocking work on a worker, then resume the command with its result. Cocoa provides [command suspension and resumption](https://developer.apple.com/documentation/foundation/nsscriptcommand/suspendexecution%28%29?language=objc) for this.

### 4. Settings can display narrower access than the host actually enforces

**`ui/src/surfaces/settings/agents.tsx:736–746,759–765`**, `crates/tervin-app/src/ctl.rs:862,879–883`

Two concrete cases leave misleading state:

- Open Bridge in two workspace windows. Widen access in one. The other retains its original `spawned` selection indefinitely.
- A widening write succeeds but the status readback fails. The catch reports a notice while leaving the old narrow selection visible.

Additionally, a transient database read failure is represented as an affirmative `spawned` status. Subsequent successful requests can resume using the stored `same-user` value without Settings changing.

**Fix:** Distinguish an unreadable setting from a confirmed narrow setting in `CtlStatus`. Invalidate stale status after a successful write, refresh on focus and visibility changes, and broadcast mode changes to other workspace windows.

### 5. Recognizable acting requests can still be refused without an audit row

**`crates/tervin-app/src/ctl.rs:1068,1086`**

An admitted caller sends:

```json
{"verb":"set-status","pane_id":"pane-a"}
```

The required `text` field is missing. Serde rejects the request before `handle`, and the parse-error arm returns directly. The newly added `refused_unread` path never runs. The same applies to a `send-key` request with a wrongly typed `keys` field.

This leaves a gap in the revised SC-002 promise covering acting requests refused before evaluation.

**Fix:** After admission, distinguish malformed JSON from a recognizable acting verb with invalid arguments. Record the latter with its origin and a bounded description of the validation failure.

### 6. A failed approval audit leaks a waiter

**`crates/tervin-app/src/ctl/ask.rs:306–333`**

The callback registers `Holds::hold` before attempting the audit. If the audit fails, the new failure branch resolves the rules-engine request directly and returns.

For example, a command requiring approval arrives while SQLite rejects its `held` row. The approval is refused, but its entry remains in `Holds::waiting`. Dropping the receiver does not remove that entry. Repeated failures accumulate entries for the lifetime of the application.

**Fix:** Call `deps.asks.holds.abandon(&request.id)` on this path, as the existing `refuse` helper does at line 371. Preferably make successful recording a prerequisite for publishing a pending approval in the engine.

### 7. A narrow pane can hide the external attribution entirely

**`ui/src/components/TerminalPane.tsx:6984–6986`**, `ui/src/lib/strings.ts:105`

The status is rendered as `{text} · reported by {actor}`. The containing header uses `overflow-hidden` and `whitespace-nowrap` at `ui/src/design/tervin/PaneHeader.tsx:124`. The status itself has no constrained width or truncation treatment.

An 80-character status in a narrow split can show only the tool's claim while clipping the attribution and subsequent header controls. Hovering displays the unqualified text again because the `title` contains only `externalStatus.text`.

**Fix:** Put a persistent external-source marker and actor before the claim. Give the claim a shrinkable, ellipsized container, preserve the other header controls, and include attribution in the tooltip. Test actual constrained-width rendering.

### 8. `set-status` does not remove every bidi control

**`crates/tervin-app/src/ctl.rs:1232,1253–1257`**, `macos.rs:2307–2311`

The reused cleaner removes Unicode overrides and isolates but leaves U+061C, U+200E and U+200F. All three are classified as `Bidi_Control` in the [Unicode property database](https://www.unicode.org/Public/17.0.0/ucd/PropList.txt).

A status containing `"building\u200f"` retains the invisible direction mark. The same omission applies to the reported tool name. This contradicts the CLI's explicit cleaning promise.

**Fix:** Remove the complete Unicode `Bidi_Control` set from both fields and isolate user-provided text from surrounding UI text. Test all twelve code points.

## P3 — Minor behaviour

### 9. External status survives the session that reported it

**`ui/src/lib/store.ts:7022,7057,7098,7289–7297`**

Set a status of `building`, exit the shell and reconnect the same UI pane to a fresh session. The old status remains. The lifecycle handlers explicitly discard `programStatus` and progress while preserving `externalStatus` through their object spreads.

**Fix:** Clear external status on exit, supervisor loss and backend-session replacement. Add a reconnect regression test.

### 10. The watch CLI gives a contradictory termination reason

**`crates/tervin-app/src/ctl/watch.rs:179–181,260–282`**

When narrowing ends a wide-only watch, the server sends the correct refusal. The CLI prints that error as another event, then reports that Tervin quit or external control was switched off. Neither happened.

**Fix:** Recognize a terminal `ok:false` response in the streaming loop, report its actual reason and exit without the generic shutdown message.

## Remaining review assessment

The PID/start-time comparisons, repeated peer lookup, parent reread and audit-token validation address the ordinary identity-change cases described in the re-plan. The immediate acting paths I inspected now check the requested audit write before proceeding. The daemon lookup also correctly uses a separate connection from the window's PTY connection.

I have treated the expressly documented shared-descriptor limitations as accepted design constraints. The watch lifetime issue above is independent of those concessions.

The most important missing regression coverage is live ancestry changes during a watch, a slow daemon during scripting admission, failed held-row recording, cross-window mode changes, and constrained-width status rendering.

**VERDICT: NO-GO**
## Brief

```text
Design and correctness review of a built change in the Tervin repository (Rust + Tauri + React).
Working tree: /Users/quintinbotes/projects/tervin-feat-access-mode. Read-only: do not modify files.

The change is `git diff e896212e..HEAD` (three commits). Spec: specs/040-gated-control-surface/
(spec.md, plan.md, replan-part-a.md, tasks.md). It adds:
1. An "access mode" for the external control socket (`tervin ctl`): by default the socket answers
   only a process descended from a process Tervin started in one of its panes. The peer pid comes
   from LOCAL_PEERPID; the parent chain is walked with proc_pidinfo (crates/tervin-app/src/peer.rs,
   crates/terminal-core/src/process.rs), matched to the pane children by pid and start time, and
   refused at a traced link. Mode `same-user` (kv row `ctl.mode`) widens it. The check runs per
   request in ctl.rs `serve_connection`; a running `watch` re-checks before each event.
2. AppleScript verbs (lib.rs, macos.rs) check the Apple event sender's audit token the same way.
3. Audit changes: the origin goes into the `requested` row; an act whose requested row cannot be
   written is not done; refusals before evaluation are recorded (ctl.rs `refused_unread`,
   ctl/acting.rs, ctl/ask.rs).
4. A Settings control for the mode (ui/src/components/agents.tsx and strings).
5. A new verb `set-status` (cli.rs, ctl.rs, App.tsx, store.ts, TerminalPane.tsx).

Protected areas: IPC, the control socket, approvals, the agent boundary. Look for real defects
the change introduces: ways a caller outside a pane is answered in the default mode (pid reuse,
races between the reads, a re-parented or traced process, fd handling, the daemon path in
state.rs `pane_children`), a request answered or an act done with no audit row, a narrowing not
taking effect, blocking work on the async runtime, a UI state that misleads the person about who
can reach the socket, and anything in set-status that renders unclean text or lets a status pass
as Tervin's own. Ignore style.

Report each finding as: severity (P1 = security or data loss, P2 = wrong behaviour a person would
hit, P3 = minor), file:line, what goes wrong with a concrete input, and the fix. End with a line
"VERDICT: GO" or "VERDICT: NO-GO".
```
