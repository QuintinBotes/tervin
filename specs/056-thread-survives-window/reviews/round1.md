# 056: the design review, round 1

Run 2026-12-26 on the first draft, with `codex exec --sandbox read-only --ephemeral -m gpt-6.3-astra -c
model_reasoning_effort=high` (codex-cli 0.180.0). **NO-GO.** Its text is verbatim below the table. The
brief allows one review, so the answers here have not been reviewed.

| Finding | Answer |
|---|---|
| 1 stale rules | Rules are read again before a take-back, strictly, and before each approval of a held Thread (D2, T006). Other Threads keep today's gap |
| 2 a command across the quit | `AgentBlocks`' commands in flight go in the handed-over state (D3, T005) |
| 3 draining is not storing | One failed write since the start of the Thread means no detach (D3, T005) |
| 4 approval against quit | One gate from the press to the confirmed write, which detach also takes; Codex moves to `decide_reporting` (plan 3, T005) |
| 5 two owners | A hold record on disk, read by every path that starts an agent; slice 1 is isolated worktrees only. **Open:** a build older than this can start a new Thread there, and Settings says so (D5, T007 to T009) |
| 6 the record can go | It is a file of its own, kept until the end is confirmed; prune is handed the held Threads (D5, T007) |
| 7 Stop releases a live checkout | Stop waits for the end and looks at the process group; a lost agent is never signalled, only named (D4, T001, T008). **Open:** a command that left the group is not seen |
| 8 looking ends the agent | `Hello` looks, `Take` owns; the holder settles a lost `Detached` (plan 1, T001) |
| 9 attaching can approve | Kernel peer token, program file, ancestry, refused when unreadable (plan 1, T003). **Open by nature:** Q5, and nothing is enabled before it |
| 10 replay order | One ordered list of requests; detach waits for Tervin's own requests; an open form is not held (plan 2, T004) |
| 11 a line past the buffer | Lines over 32 MiB are discarded and said, below the 64 MiB bound; each pipe has its reader; exit follows output (T001, T004) |
| 12 lost read as ended | No time where none was seen; inspector, Slack notice and registration state named (D4, T007, T011) |
| 13 history hidden | Merged by event id (plan 4, T011) |
| 14 understated | MCP tools, printed secrets, arguments and the preview token are said (D2, D5, the first slice) |
| P3 | Seven bumps, the source of 2.1.295 and the hook client's own timeout are corrected. This file is the absent one |

Taken out on its advice: taking back across builds, shared folders, resumed and forked Threads.

---

# Design review — spec 056

The byte-only holder is a sound direction. Keeping policy decisions in the app removes one source of stale approvals. The proposed handover still loses information and leaves several ways around exclusive ownership.

## P1 — unsafe or data lost

1. **Design and existing code — stale rules can decide a request.** Start two Tervins. Add a deny in A, then let B take back a waiting Thread and approve the command. B has its startup copy of the rules. Even within one process, adding a deny after the sheet opens does not invalidate the pending approval. Global rules come from SQLite, not `rules.toml`, and unreadable rules are skipped. Project rules can also remain cached. Require a fresh, successful policy read before attachment and revalidate before approval. `plan.md:75–85`, `state.rs:1395–1404,3203–3255`, `project_rules.rs:393–420`, `policy.rs:1515–1574`.

2. **Design — a command spanning quit loses its Block and Run.** Receive `item/started`, quit, then receive `item/completed` on return. `AgentBlocks` holds the unfinished command and accumulated output exclusively in app memory. The new instance ignores a completion without its start. Include that state in the handover, preserving original timestamps and attribution. `plan.md:52–58`, `agent_blocks.rs:158–185,237–262,380`, `ledger.rs:319–339`.

3. **Design and existing code — draining does not prove storage.** Make SQLite reject an event, Block, Run or `left_waiting` row, then quit. The drain discards errors, Block persistence logs them, and recorder settlement counts completed jobs even when writing failed. A successful detach could permanently discard the only recoverable bytes. Require per-Thread evidence of successful writes throughout the attachment. `plan.md:70–73`, `commands.rs:8630–8648,8756–8789`, `agent_blocks.rs:425–438`, `recorder.rs:43–78,261–272`.

4. **Design and existing code — approval withdrawal races delivery.** Approve while the recorder is blocked, then quit. Resolution removes the pending request before its recording job wakes the adapter. Withdrawal can miss it. Codex calls `decide`, so it supplies no `Delivery` report today. A refusal can even acquire an enforced Run before its pipe write fails. Serialize admission, resolution, recording, delivery and detachment. Preserve the existing distinction between attempted and successful recording. `commands.rs:5053,5134–5176`, `app_server.rs:1399–1438`, `state.rs:4696–4713,4962–4974,5153–5168`.

5. **Design and existing code — exclusive ownership has holes.** While A holds a session, B can use `thread_start` with its `resume_id` and the same shared directory. Codex selects `thread/resume`. Two fresh launches can also share a checkout. An older build ignores the new JSON field entirely. `state.verdicts` is process-local. Require cross-process ownership of session and checkout, covering all launch paths and incompatible builds. Check pane adoption too. `plan.md:89–92`, `commands.rs:6592–6626,7814–7836,8910–8923`, `app_server.rs:815–820`, `pane_agents.rs:288–316`.

6. **Design and existing code — the ownership record can disappear.** Reopen after the retention cutoff. Startup prunes with an empty held set before recovery, potentially deleting the Thread. Changing retention in another app has the same problem. Stop clears the launch record before confirmation, and a failed mode write clears it too. Preserve ownership independently until confirmed retirement. `state.rs:1429–1436`, `tasks.rs:268–270`, `store.rs:1851–1864`, `commands.rs:9737–9739,10976–10981,11024–11036`.

7. **Design and existing code — Stop can release a live checkout.** Stop a composer agent that ignores EOF. Today's non-Task retirement calls `shutdown()` without awaiting reaping. Kill the holder instead and a surviving command can outlive the agent leader. The existing process reader also conflates absence with permission failure. Require confirmed termination of the relevant processes, retain uncertain ownership, and avoid PID-check-then-signal races. `work.rs:4594–4609`, `app_server.rs:1946–1955`, `terminal-core/src/process.rs:18–21,45–65`, `spec.md:105–110`.

8. **Design — refusal can kill the agent.** Connect, receive `Welcome`, discover incompatible state or replaced placement, then disconnect. The protocol says this ends the agent. Introduce a non-owning inspection phase and explicit acquisition. Define which side owns a detach whose acknowledgement was lost. `plan.md:20–35,79–85`.

9. **Design — attachment remains an approval bypass.** A same-user client passing the proposed checks can send an acceptance without a person. Attachment counts detect this afterward. `peer.rs:162–181` validates an Apple-event token and returns a PID. It supplies neither socket authentication nor executable verification. Specify mutual authentication, fail-closed ancestry checks, replacement identity and the residual risk requiring Q5 acceptance. `spec.md:125–129,207`, `peer.rs:9–12,119–146`.

## P2 — behaviour a person will encounter

10. **Design and existing code — replay ordering is incomplete.** Send an approval immediately followed by its resolution. Approval admission runs asynchronously, and resolution never removes the open request. A stale sheet can appear after `CaughtUp`. A steer acknowledged after detach also loses its prompt event. Serialize protocol admission and withdrawal, settle outstanding RPCs, and handle MCP forms separately. `app_server.rs:1002–1039,1062–1073,1546–1567`, `state.rs:4278–4283`.

11. **Design — the buffer can deadlock.** Print one JSON line exceeding 64 MiB. The holder stops reading before the newline, while the adapter cannot finish the line. Define bounded partial-line handling, independently drain stderr, and order final output before exit. `plan.md:31–34,47–50`, `app_server.rs:935–937`.

12. **Design and existing code — lost becomes ended.** Kill the holder while disconnected. Its death time is unknown. The inspector says “The session ended”, and configured Slack notifications say “Thread ended”. Registration also resets a previously waiting Thread to Starting. Preserve observed state and distinguish loss, turn completion and process exit everywhere. `spec.md:106–108`, `commands.rs:8509–8514,8558`, `connect.rs:381–403`, `ui/src/lib/strings.ts:570`.

13. **Design and existing code — history can disappear from view.** Reattach before opening the stored timeline. The launch announcement clears `storedOnly`, so subsequent history loading considers earlier events already loaded. Merge stored and replayed events by ID. `ui/src/App.tsx:729–746`, `ui/src/lib/store.ts:5530–5532,9241–9248`.

14. **Design — unattended activity and secrets are understated.** A configured MCP tool can act outside Codex’s sandbox. An agent printing an environment secret puts it on the socket and potentially in stored raw events. Profile arguments appear in holder argv. After restart the inherited browser-drive token is also unusable. Disclose these limits and disable unsupported integrations. `codex/runtime.rs:448–453`, `plan.md:9–11`, `store.rs:1654–1661`, `drive.rs:57–76`, `ctl/browse.rs:193–199`.

## P3 — citation corrections

The spawn, macOS hide, quit, `HumanOnce`, daemon detachment and socket-budget citations check out. Protocol 8 means seven documented bumps. Claude’s 2.1.295 threshold was inferred, with 2.1.318 observed. Increasing hook settings alone leaves the client’s 60-second timeout (`hooks.rs:116–125,957–976`). `reviews/round1.md` is absent.

I reviewed source and documents only. No tests, live agents, macOS replacement, process survival or memory costs were exercised.

## Decision

**NO-GO.** The smallest viable revision keeps opt-in, fresh, isolated Codex composer Threads and clean quit. Defer replacement compatibility, shared checkouts, resumed launches and preview driving. Add explicit acquisition and detach ownership, fresh policy enforcement, complete handover including unfinished Blocks, verified persistence, retention protection and confirmed cleanup. Make the failure sequences above acceptance tests and resolve Q5 before enabling attachment.
