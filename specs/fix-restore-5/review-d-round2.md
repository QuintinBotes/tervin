**P2 · INTRODUCED — A blocked attach can now make an existing subscriber miss another pane’s `Exited`.** Run `sh -c 'exec sleep 60 </dev/null >/dev/null 2>&1'` in pane B. Once B’s pump is in `wait()`, close B from one connection. Close holds the registry write lock while waiting for B’s child mutex. From a second connection already watching pane A, attach to pane C. That attach takes `exit_gate` and blocks on the registry. Now let A exit with status 7. A’s pump blocks on `exit_gate` *before* it can send `Exited`. After five seconds the second client ends its connection and loses A’s status. On `4fc768c4`, A queued `Exited(7)` before attempting the blocked registry reap, so the subscriber could receive it before the attach timed out. Synchronizing attach and exit per pane would keep C’s wait out of A’s notification path. [Attach and exit gates][gates] · [Registry close][close] · [Base exit ordering][base-exit] · [Client timeout][timeout]

**P2 · PRE-EXISTING — A child can exit before the reader observes EOF.** Let `sh -c 'printf LAST; exit 3'` finish, then attach before the reader processes EOF. `session.is_alive()` still returns `true`, so the daemon sends `Panes(alive: true)` and `Replayed` for a child that has already exited. The change fixes the interval **after the reader clears `alive`**. The distinction matters if #503’s starting point is the actual child exit. [Reader and `alive` flag][reader] · [Attach decision][attach]

### Round-one findings

| Finding | Status at `894cde2b` |
|---|---|
| 1. P2 · INTRODUCED in round one — unrelated slow spawn | **Closed.** An attach takes `exit_gate` alone. An exit waiting behind a slow spawn has yet to acquire `exit_gate`, so that spawn cannot by itself block another client’s attach. [Gate order][gates] |
| 2. P2 · PRE-EXISTING — final bytes drawn in the replacement shell | **Open.** If the reader queues `LAST` and clears `alive` before the pump flushes, a finished attach still subscribes to chunks. The window can start its fallback shell and then draw `LAST` through the old callback. [Subscription][attach] · [Final flush][flush] · [Window callback][output] |
| 3. P2 · PRE-EXISTING — another pane’s reap or an explicit close loses the exit | **Open.** Let A and B reach EOF, then let A announce first. Its registry-wide reap removes B. An attach to B before B’s announcement gets `Refused` and misses `Exited`. Close creates the same gap. Reusing B’s ID in that gap also lets the old pump announce an exit to the replacement’s subscriber and remove its backlog. [Registry reap][reap] · [Exit cleanup][cleanup] |
| 4. P2 · PRE-EXISTING — close stalls the registry | **Open.** In the `sleep 60` example above, B’s pump holds the child mutex in `wait()` and close retains the registry write lock while trying to kill B. An unrelated attach can exhaust its five-second deadline. [Pump wait][flush] · [Registry close][close] |
| 5. P2 · PRE-EXISTING — the window discards a delivered `Exited` | **Open.** If a restored child exits just after `Panes(alive: true)`, the exit listener can run before `takeBackSession` installs `backendPaneId`. It discards the event, then the attach continuation marks the dead pane running. [Exit listener][listener] · [Attach continuation][continuation] |
| 6. P3 · INTRODUCED in round one — test can pass through the remembered-exit path | **Closed.** The test holds `spawn_gate` until the synchronous attach returns. The pump cannot record or reap this exit first, so the test exercises the `!alive` branch. [Regression test][test] |

I found no direct lock-order inversion. The new failure above is a lock wait that delays notification. Omitting `Replayed` does not itself hang `DaemonClient::attach`: it returns on `Panes`, drops the boundary callback for a finished pane, and retains the sink for `Exited`. This was a read-only source review. I did not run tests. [Client attach][client]

[gates]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/daemon/server.rs#L689-L714
[attach]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/daemon/server.rs#L548-L575
[close]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/registry.rs#L58-L64
[base-exit]: https://github.com/QuintinBotes/tervin/blob/4fc768c4/crates/terminal-core/src/daemon/server.rs#L682-L701
[timeout]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/daemon/client.rs#L623-L659
[reader]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/pty.rs#L798-L814
[flush]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/pty.rs#L903-L929
[output]: https://github.com/QuintinBotes/tervin/blob/894cde2b/ui/src/components/TerminalPane.tsx#L4129-L4137
[reap]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/registry.rs#L78-L89
[cleanup]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/daemon/server.rs#L696-L714
[listener]: https://github.com/QuintinBotes/tervin/blob/894cde2b/ui/src/components/TerminalPane.tsx#L5540-L5549
[continuation]: https://github.com/QuintinBotes/tervin/blob/894cde2b/ui/src/components/TerminalPane.tsx#L4181-L4205
[test]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/daemon/server.rs#L1342-L1358
[client]: https://github.com/QuintinBotes/tervin/blob/894cde2b/crates/terminal-core/src/daemon/client.rs#L389-L418

NO-GO