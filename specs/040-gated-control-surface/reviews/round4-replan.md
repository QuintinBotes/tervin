# Round 4: the Part A re-plan

Run 2026-12-17 by the worktree session with `codex exec -m gpt-6.3-astra --sandbox read-only -c model_reasoning_effort=high`, brief below, against `replan-part-a.md` as first written. The verdict is the run's final message, unedited. The re-plan was revised after it (its "Review of the re-plan" section).

Brief:

```text
Design review, read-only. Repository: this worktree (Tervin, Rust + React). Do not edit files.

Read specs/040-gated-control-surface/replan-part-a.md: a revised design for the control socket's access mode (spec 040 Part A). It must answer every open finding of the earlier review rounds, recorded in specs/040-gated-control-surface/reviews/round1.md, round2.md and round3.md, and summarised in plan.md under "Part A taken out after round 3". Background: spec.md, plan.md, research.md, review-gate.md in the same folder.

Check the design against the current code it will change: crates/tervin-app/src/ctl.rs (serve_connection, handle, audit_pair, CtlDeps, CtlStatus), crates/tervin-app/src/ctl/*.rs, crates/tervin-app/src/lib.rs (scripting_new_tab, scripting_run_workflow), crates/tervin-app/src/state.rs (Terminals), crates/terminal-core/src/process.rs, crates/terminal-core/src/daemon (PaneStatus.child), crates/tervin-app/src/commands.rs (settings_set, OWNED_KEYS).

Questions:
1. Does the design close round 3's P1 (a request handled after its sole client has gone, its process id reused by a pane descendant)? Give a concrete sequence of events if it does not.
2. Is each round-3 P2 answered by a concrete design (wording that claims no more than was read, ENOTCONN described correctly, SC-002, Settings and documents)?
3. Does the design introduce any new correctness or security problem in the socket, the audit rows, the IPC surface or the AppleScript verbs?
4. Is anything stated as conceded actually closable with little mechanism, or anything claimed as closed actually open?

Rate each finding P1 (a request from outside every pane is answered or attributed to a pane under the default mode), P2 (a claim the code or documents make that is false, or a required behaviour missing), P3 (minor). Each P1 or P2 needs a concrete input or sequence. End with one line: "Part A re-plan: GO" or "Part A re-plan: NO-GO".
```

Verdict:

```text
**Round 3’s sole-client P1 is closed by the proposed ordering.** Part A as a whole is still a NO-GO. The debugger concession is substantially avoidable, audit completeness remains unresolved, and two explicit requirements have been deferred without an owner decision.

I reviewed `e896212e`, the revision named in the re-plan. This was a read-only source and design review. I changed no files and ran no tests.

## Findings

### P1 — The debugger concession has a small, available mitigation

[Re-plan, items 3 and 9](specs/040-gated-control-surface/replan-part-a.md#L27)

An outside process is running. A debugger started in a Tervin pane attaches to it. The resumed outside process sends `{"verb":"list-panes"}`. Its current parent chain reaches the debugger and the recorded pane child. Both final checks pass.

This is the conceded round-1 case, but the existing process lookup already obtains information that can reject it. Darwin supplies `PROC_FLAG_TRACED` in `proc_bsdinfo.pbi_flags`, from the same kernel flag used during debugger attachment. [XNU process information](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/proc_info.c#L649-L677) and [debugger attachment](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/mach_process.c#L264-L280).

Carry that flag through [process.rs:31–60](crates/terminal-core/src/process.rs#L31) and return *could not establish* when a traced link supplies the ancestry evidence. This also refuses some genuine descendants being debugged, a tradeoff worth stating. It requires no additional syscall or daemon protocol change.

### P2 — The positive origin and failure reasons still overstate the evidence

[Re-plan, lines 29–48 and 62–70](specs/040-gated-control-surface/replan-part-a.md#L29)

The conceded shared-connection sequence remains sufficient. An outside helper writes `open-tab`, then a pane process sharing the connection writes `list-panes` before either peer sample. Both samples name the pane process. The first request receives an audit origin claiming it **started in that pane**.

The walk established that the sampled peer’s current ancestry matched a recorded pane child. Record that observation instead. The last sentence of item 3.5 also claims more than the two samples establish.

Similarly, if a second process uses a shared connection during the walk, the original caller may still be alive and connected. “The caller went away” is false. Say that the peer identity changed or could no longer be verified.

### P2 — A successful action can still lose its only origin row

[ctl.rs:1484–1515](crates/tervin-app/src/ctl.rs#L1484), [ctl/ask.rs:283–315](crates/tervin-app/src/ctl/ask.rs#L283)

Send an admitted `{"verb":"open-tab"}`. Let SQLite reject the `requested` insert and accept the subsequent `decided` insert. `audit_pair` discards the first error, returns the second row’s ID, and `open_tab` emits the event. No row identifies the requesting actor or origin.

The held path also ignores the result of `audit` before publishing a hold.

Check both writes and propagate failure through the immediate and held paths. Test failure of the first insert independently. This remains necessary even if Q-A1 is accepted.

### P2 — SC-002 remains open beyond Q-A1

[Re-plan, items 5–6](specs/040-gated-control-surface/replan-part-a.md#L62), [spec.md:109](specs/040-gated-control-surface/spec.md#L109)

There are two distinct omissions.

- `{"verb":"send-text","pane_id":"gone","text":"hello"}` still returns before any row at [ctl.rs:1621](crates/tervin-app/src/ctl.rs#L1621). Q-A1 proposes changing the acceptance criterion. It does not satisfy the existing one.
- `{"verb":"answer","request_id":"<live-id>","outcome":"deny"}` actually changes a pending request. Its [resolver row](crates/tervin-app/src/commands.rs#L4574) contains the actor and denial reason but no origin. This is outside the malformed-request exception.

Also, “every acting request that reaches Tervin Rules” is an inaccurate definition of the existing audit coverage. A successful `open-tab` and a non-submitting `send-text` both act and are audited without Rules evaluation.

Define the covered requests explicitly and resolve the exceptions before implementation.

### P2 — AppleScript contradicts the recorded T031 decision

[Tasks, T031](specs/040-gated-control-surface/tasks.md#L95), [re-plan, item 7](specs/040-gated-control-surface/replan-part-a.md#L81)

With External control enabled and `spawned` selected, run `osascript -e 'tell application "Tervin" to new tab'` from a genuine pane. The proposed implementation refuses it unconditionally. T031 requires sender descent to be checked.

The safer alternative already has platform support. The installed SDK exposes `NSScriptCommand.appleEvent` and the read-only `keySenderAuditTokenAttr`. Darwin’s [`proc_pidpath_audittoken`](https://github.com/apple-oss-distributions/xnu/blob/main/libsyscall/wrappers/libproc/libproc.c#L270-L290) performs a PID-version-checked lookup. This gives the design a concrete way to validate the event sender across the walk, refusing missing or unverifiable tokens.

The proposed blanket refusal is conservative, but it requires a changed owner decision. Its error should also explain that AppleScript is disabled in this mode.

### P2 — Narrowing the mode leaves existing watches active

[ctl.rs:924–934](crates/tervin-app/src/ctl.rs#L924), [ctl/watch.rs:146–185](crates/tervin-app/src/ctl/watch.rs#L146)

An outside client starts `watch` under `same-user`. The person switches to `spawned`. A subsequent approval decision is still delivered to that client. The watch loop never returns to `serve_connection` for another check.

The design needs an explicit lifetime rule for existing subscriptions. I recommend ending watches when the mode narrows and requiring reconnection. Also specify whether previously held actions survive narrowing. Switching External control off already has a separate withdrawal mechanism.

### P2 — The daemon lookup can disconnect the window

[daemon/client.rs:487–493](crates/terminal-core/src/daemon/client.rs#L487), [daemon/client.rs:652–660](crates/terminal-core/src/daemon/client.rs#L652)

An outside caller sends `list-panes` while the daemon is slow. If `Terminals::pane_children` calls `daemon.current().list()` and the five-second deadline expires, the client ends its connection. That connection also carries the window’s terminal traffic.

The proposed “could not establish” response conceals a potentially much larger effect on existing panes. Specify an isolated lookup connection or another design that preserves the active terminal connection on lookup timeout. Keep the blocking operation off the socket’s single Tokio worker.

### P2 — FR-009 is explicitly omitted, and the count is still wrong

[Re-plan, lines 10–12 and 89–92](specs/040-gated-control-surface/replan-part-a.md#L89)

An admitted `{"verb":"disclosure"}` would still lack the required acting-verb list. The one-list constraint is straightforward to preserve by adding classification metadata to [VerbSpec](crates/tervin-app/src/cli.rs#L210) and deriving the list from `CTL.verbs`.

I counted **29 verbs**, including `watch` and `capabilities`, in both the CLI table and `Request`. The re-plan says thirty. Its claim that every acting verb is evaluated as `Subject::Control` is also false for `open-tab`, prompt fills, submitted commands and `answer`.

### P2 — Settings has additional contradictory states

With `ctl.enabled=on`, `ctl.mode` absent and a failed socket bind, the proposed AppleScript policy refuses both verbs. Three existing messages would still say they answer.

- [Startup notice in lib.rs:1190](crates/tervin-app/src/lib.rs#L1190)
- [Failed switch-off message in ctl.rs:867](crates/tervin-app/src/ctl.rs#L867)
- [Bridge’s missing-socket message in agents.tsx:794](ui/src/surfaces/settings/agents.tsx#L794)

Make those messages mode-aware. The ordinary Bridge hint also needs to reflect the current held-request behavior.

## Round 3 closure assessment

| Earlier finding | Assessment |
|---|---|
| Sole-client PID reuse | **Closed.** The final peer lookup rejects the disconnected endpoint before dispatch, even if the first process read observed a replacement. |
| `ENOTCONN` | **Partly closed.** Item 2 correctly distinguishes connection state from descriptor ownership. Item 3.1 still assigns a stronger explanation to every lookup failure. [Research R1/R3](specs/040-gated-control-surface/research.md#L17) also retains the old claims. |
| Missing pane identity and detached caller | **Mostly closed.** The revised negative wording is substantially better. Count only live panes with unavailable identities, since [daemon/server.rs:769](crates/terminal-core/src/daemon/server.rs#L769) also returns remembered exits with `child: None`. Positive attribution remains overstated. |
| Settings and documents | **Concrete design supplied**, with the additional contradictory states above. |
| Stale `split-pane` count | **Specific reference removed**, but the replacement count and classification are inaccurate. |
| SC-002 | **Open.** Q-A1, successful `answer` requests and failed origin writes remain unresolved. |

The sole-client conclusion follows directly from Darwin’s [peer PID lookup](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c#L810-L832). Once the sole endpoint disconnects, the second lookup fails. A descriptor retained in a queued message is a different case, correctly conceded in item 9. [`LOCAL_PEERTOKEN`](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/uipc_usrreq.c#L859-L893) does not cheaply eliminate that residual race because it resolves the stored PID at lookup time.

## P3 — Implementation and test details

- Make the mode read explicit at connection establishment and on every request, including subsequent lines on an existing stream. Add a live mode-change test.
- `read_with_parent` already exists. It returns `Option`, so specific `EPERM` and `ESRCH` explanations need a richer result.
- `settings_set` is a valid existing writer for `ctl.mode`. It is neither reserved nor mirrored. However, adding `mode` to `CtlStatus` does reshape both IPC responses. Refresh the status after a successful settings write.
- Include the separate [agent_discovery.rs fixture](crates/tervin-app/tests/agent_discovery.rs#L36), the existing scripting success tests, and a real daemon-held pane test. Changing only `external_control.rs`’s fixture leaves other existing socket tests expecting admission under the new default.

The revised ordering is worth keeping. The remaining blockers concern what the check establishes, whether that evidence survives into the audit, and whether the other surfaces honor the same decision.

Part A re-plan: NO-GO```
