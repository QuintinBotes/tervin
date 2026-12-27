## Correctness review

The queue fixes the original blocking write. I found several correctness issues that prevent approval.

### P1

**Silent loss of terminal input — introduced**  
`ui/src/components/TerminalPane.tsx:5888`, `ui/src/main.tsx:226–230`, `crates/session-manager/src/tmux_control.rs:776–777`

With the writer blocked and roughly 16 MiB queued, a paste can be refused while a subsequent Return still fits. The shell can eventually execute the incomplete line. `pty_write` returns the error correctly, but the terminal discards its promise and the global rejection handler only logs it after startup. The user receives no warning. Resize refusals are similarly silent at `TerminalPane.tsx:5909`.

**A destructive command can execute after timing out while still unsent — introduced**  
`crates/tervin-app/src/tmux_cc/follow.rs:530–538`, `crates/session-manager/src/tmux_control.rs:554–557`

Block the writer on a paste, then confirm closing a followed window. `kill-window` enters the queue. Ten seconds later the action reports a timeout, although the writer has never taken that command. If the client resumes reading later, the window is killed, potentially after the user has resumed work in it.

Previously the reply timeout began after the synchronous write completed. Uncertainty about commands already sent existed before. Timing out a command still waiting locally is new.

### P2

**A refused layout update leaves incorrect state — introduced**  
`crates/tervin-app/src/tmux_cc/follow.rs:395–440`

Leave enough command capacity for `refresh-client` but insufficient capacity for `select-layout`. The first enters, the second is refused. `settle` has already committed `asked`, `line` and `layout`, and clears only `telling`. After recovery, an identical resize can return at line 397 without ever sending the missing layout. Both commands need atomic admission and the optimistic state needs rollback on refusal.

**A refused arrangement question can lose the last notification — introduced**  
`crates/tervin-app/src/tmux_cc/follow.rs:152–196`

With the command queue full, receive a window addition, then another layout notification while `asking` is true. The second sets `ask_again`. The refused question merely clears `asking`. Nothing schedules another question when capacity returns. Without another notification, the displayed session stays stale.

**A reconnect resize can leave the shell one row short — introduced**  
`crates/tervin-app/src/tmux_cc.rs:557–564,635–638`

With capacity for one resize, the temporary 80×23 resize succeeds and the restoring 80×24 resize is refused. The redraw flag has already been consumed. Once the queue drains, tmux remains at 80×23 unless another resize occurs. A refused capture also leaves `redraw` armed despite no replay being painted.

**`%exit` does not release pending callers — pre-existing**  
`crates/session-manager/src/tmux_control.rs:945–952,983–992`

Have a client acknowledge attach, accept a command, emit `%exit` and keep stdout open. The connection reports ended, but pending callbacks remain until EOF. A synchronous caller gets `TimedOut` after ten seconds. An asynchronous callback can wait indefinitely. The new writer can also continue processing queued bytes until closure.

**Detach treats a server refusal as success — pre-existing, retained by the new implementation**  
`crates/session-manager/src/tmux_control.rs:852–864`

A client answering `detach-client` with `%error` and remaining attached invokes the callback with `Err(Refused)`. The callback discards that result and signals success. The fallback never cuts the client, and IPC reports success despite the connection remaining live.

**Dropping the application registry can leave the client and threads running — pre-existing, with an additional writer thread introduced**  
`crates/tervin-app/src/tmux_cc.rs:298–308,505–517`, `crates/session-manager/src/tmux_control.rs:670–678`

Attach a client that subsequently sleeps indefinitely, then drop `TmuxCc` without explicitly closing it. The reader's sink retains the connections registry, which retains the connection. `ControlMode::drop` never runs. The child, reader and new writer survive. The direct `ControlMode` drop test bypasses this ownership chain.

### P3

- **The two budgets are asymmetric.** `crates/session-manager/src/tmux_control.rs:772–778` counts command bytes against input capacity. A pending resize alone can prevent an otherwise admissible oversized paste. The empty-queue exception also applies to arbitrarily large non-input commands.
- **The refusal overstates the observation.** `crates/session-manager/src/tmux_control.rs:183` claims tmux is not reading. Queue saturation establishes insufficient capacity, including when a healthy client is draining slowly.
- **The changelog overstates closing behavior.** `CHANGELOG.md:267–268`, `ui/src/lib/tmuxtabs.ts:98–105` — closing a followed tab waits for `kill-window`. A stuck client times out and leaves the tab attached. The new close test exercises `pane_close` on an owned, non-followed connection.

### Test coverage

| Test location | Assessment |
|---|---|
| `tmux_control.rs:1310` | Proves refusal leaves byte and callback counts unchanged. The accepted resize still fits within the remaining input capacity, so it does not prove reserved capacity. |
| `tmux_control.rs:1335` | Proves direct drop releases both queue-owning threads. |
| `tmux_control.rs:1346` | Proves a failed write ends the connection and releases at least one callback. |
| `session-manager/tests/tmux_control.rs:718` | Good real-tmux coverage of concurrent reply matching and paste ordering. |
| `tmux_stuck_client.rs:176` | Proves another PTY remains writable and backend close succeeds. Does not verify a visible refusal or followed-tab close. |
| `tmux_stuck_client.rs:224` | The waiting thread is unsynchronized. It can start after detach and receive `Ended` from lookup alone. The replacement also loses the former assertion that another registry operation completes during detach. |
| `tmux_stuck_client.rs:135–144` | Claims exactly one end event but checks only that at least one exists. |

### What holds

The shared queue lock preserves byte and callback ordering across concurrent admissions. Refused batches leave neither bytes nor callbacks behind. Pipe writes, reply callbacks and child termination happen outside the queue lock. I found no child-lock inversion. EOF drains pending callbacks under a closure check that prevents later admission. The origin machinery correctly withdraws failed dispatches, and gated dispatches are excluded from tmux panes.

Read-only review completed against `git diff HEAD~1`. No files changed and no tests run.

**NO-GO**