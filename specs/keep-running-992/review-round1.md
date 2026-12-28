# Codex review, round 1 (#992)

One review of the built diff at `245ebe7c`, read-only, by gpt-6.3-astra at high effort. Verdict: fix first.
There was no second review, so nobody but the tests has checked the fixes. All are in the commit that adds
this file. Tests are in `crates/tervin-app/tests/keep_running.rs` unless another file is named.

| # | Finding | What was done |
| --- | --- | --- |
| 1 | P1. Agreeing to end terminals can end others | **Narrowed.** Only the named terminals are ended, by id, and one opened meanwhile is asked about (`a_terminal_opened_while_the_question_is_up_is_asked_about_and_not_ended_unnamed`, `quitting_and_ending_the_terminals_ends_the_ones_named_and_no_other`). Left: an update stops an older supervisor once its list is empty, and one opened in the milliseconds between is lost. The older one has no message to refuse new work. |
| 2 | P1. The pid in the lock file can be another process's | Fixed on macOS: the lock and the socket's peer must name the same pid (`a_supervisor_is_not_signalled_by_a_number_left_in_the_lock_file`). Two askers no longer take each other for a daemon. Elsewhere the lock alone still decides; only macOS is supported. |
| 3 | P1. Attach inside a Tervin pane writes the other pane's output into a Block | Fixed: attach refuses there (`attach_does_not_run_where_tervin_would_record_what_the_other_terminal_prints`). It knows by `TERVIN_PANE`, so a shell that dropped it, such as one reached by ssh back to this Mac, is not recognised. |
| 4 | P1. Attach can hang as it leaves | Fixed: output waits only while the terminal has room, and the wake pipe never blocks (`attach_ends_on_a_signal_while_its_terminal_reads_nothing`). |
| 5 | P1. Not every mode or signal is covered | **Narrowed.** Reverse video, four more modes and SIGUSR1, SIGUSR2 and SIGALRM are covered, and the documents no longer say "every". A mode no list has, and a signal like SIGSEGV, still leave it as it was. |
| 6 | P1. The update names eight and ends all | Fixed: all are named, up to forty; past that nothing is offered and Settings lists them (`terminals_that_keep_running_are_named_and_can_be_ended` in `quit.rs`). A terminal whose program is unknown is named by its id. The limit of forty has no test. |
| 7 | P1. A lost second connection falls back without a word | Fixed: the first connection is the one used, and an unknown program path is said. No test: the moment cannot be produced from outside. |
| 8 | P2. Switched off, a running supervisor is still used for new terminals | Fixed (`switched_off_a_kept_terminal_is_still_shown_and_a_new_one_ends_with_the_window`). |
| 9 | P2. A key read in pieces is missed | Fixed (`it_leaves_a_program_that_has_the_terminal_spell_keys_out` in `attach.rs`), except for a cut directly after `ESC [`, which is also what Alt and `[` sends. |
| 10 | P2. A pane of the window's own is a stranger to `tervin ctl` while the daemon is gone | Fixed (the last lines of the test of 8). |
| 11 | P2. Seven days is per supervisor and not per terminal | The text now says so. |
| P3 | Usage without the id; cards from attach | Both texts fixed. |
| P3 | Load does not count terminals an older supervisor holds | Left. |
| Before | P1. Two panes opening at once can strand one | Fixed: one connection is made at a time. No test. |
| Before | P2. A tab nobody opened loses its shell at the second relaunch | Fixed (`saves_the_session_of_a_pane_whose_tab_nobody_has_opened_since_the_launch` in `session.test.ts`). |
| Before | P2. An inquiry has no limit as a whole | Fixed: each answer has one deadline. No test. |
| Before | A supervisor started by an older CLI keeps the environment it had | Left. It ends when that supervisor is stopped once. |

## The review as it came


**The design is sound in its broad shape.** Reusing the existing supervisor, keeping the protocol unchanged, separating cross-version inquiries from normal attachment, and keeping the quick terminal in-process are good decisions. The problems are concentrated in the transitions between those states.

I reviewed `origin/terminal-batch-1...HEAD` at `245ebe7c`, against merge base `3d316723`. This was a read-only source review. I did not build the application, run the tests, or reproduce the races on a live Mac. The sequences below follow from the implementation.

File references below are relative to `crates/tervin-app/src/` unless otherwise indicated.

## P1 — Fix before shipping

### 1. Consent to replace a supervisor can end different work

`kept.rs:217–240, 290–301` · `quit.rs:204–217, 290–297`

The inquiry, confirmation and termination are three independent operations. The confirmation retains neither the supervisor's identity nor the pane IDs it covered.

**Sequence**

1. An update lists supervisor A, holding a build, and displays the question.
2. While the question is open, another client opens a second terminal in A.
3. The person agrees to close the listed build.
4. `stop(socket)` terminates A and both terminals.

There is a worse variation. A disappears while the question is open, supervisor B takes its place, and the same confirmation terminates B. Even the automatic replacement of an empty supervisor has a smaller version of this race.

The quit button has the same defect. It remembers one boolean and resolves the target again during `RunEvent::Exit`.

**Fix:** Bind consent to a particular supervisor and set of panes. Revalidate before acting and refuse changed circumstances. For a strict guarantee, replacement needs coordination with the supervisor so it cannot accept new work between validation and termination.

### 2. A lock-file PID does not establish which process will receive SIGTERM

`kept.rs:290–303` · `daemon.rs:553–570` · `crates/terminal-core/src/daemon/server.rs:909–920, 946–958`

The lock file survives the daemon. A new daemon acquires its lock **before** replacing the previous PID.

**Sequence**

1. A daemon exits, leaving its PID in the file.
2. That PID is eventually reused.
3. A replacement daemon acquires the lock and is descheduled before truncating the file.
4. A stop request observes the occupied lock, reads the stale PID and signals the unrelated process.

Two concurrent lock probes can also mistake each other's temporary exclusive lock for a daemon.

The underlying lock weakness predates this change. #992 exposes it to automatic replacement and GUI quit. The CLI has additionally acquired a second PID lookup between announcing the target and signalling it.

**Fix:** Establish the serving process's identity from the connected socket and verify its lifetime. Never authorize termination from the lock file alone.

### 3. `tervin attach` can write another pane's output to disk

`attach.rs:204–208, 257–270` · `commands.rs:688–692, 1465–1488` · `crates/block-engine/src/builder.rs:1151–1164, 1207–1225`

**Sequence**

1. A kept terminal produces sensitive output while Tervin is closed.
2. Open another ordinary Tervin pane with shell integration.
3. Run `tervin attach <first-pane-id>` there.
4. Detach normally.

The self-attachment check permits attachment from a different Tervin pane. The replay is written to that pane's ordinary screen. Its outer shell has an open Block for `tervin attach`, so the outer Block builder captures the replay and subsequent output and can persist it to SQLite or a spill file.

The existing test at `tests/keep_running.rs:316–349` exercises listing and checks the daemon's files. It never exercises this recording path.

This breaks requirement 4 and contradicts the recording claim in `SECURITY.md:328–330`.

**Fix:** Prevent nested attachment into a recording pane, or provide an explicit capture-suppression mechanism covering the entire attachment, including replay.

### 4. Attachment cleanup can hang indefinitely

`attach.rs:125–146, 157–175, 214–221, 282–294`

There are two independent blocking paths.

- **Blocked output.** Stop consuming output from the outer PTY while the attached pane produces continuous output. `draw()` holds `SHOWING` and stdout during its blocking write. Send SIGTERM. `put_back()` times out on `SHOWING`, skips terminal-mode cleanup, and the subsequent `println!` attempts to acquire the same blocked stdout lock.
- **Blocked signal handler.** The wake pipe is blocking. While the main loop is unable to drain it, sufficiently many resize notifications fill it. A signal handler can then block in `write()`, including on the very thread responsible for draining the pipe.

The 500 ms lock timeout does not bound the exit path.

**Fix:** Make signal notification nonblocking, preserve pending termination independently of the pipe, and ensure cleanup and final reporting never depend on an indefinitely blocked output writer.

### 5. The terminal restoration guarantee is incomplete even on ordinary exits

`attach.rs:114–146, 235–255`

Two concrete cases:

- A program in the attached pane enables reverse-video mode with `ESC[?5h`. Detach with Ctrl-Backslash, `d`. `LEAVE` contains no corresponding reset, so a supporting outer terminal remains reversed.
- Deliver `SIGUSR1` to an attached process. Its default disposition terminates the process without running the guard or panic hook. The outer terminal can remain raw.

The code also ignores failures from `tcsetattr`, including the restoration call.

The claim in `docs/ARCHITECTURE.md:963–966` that every mode is restored on every exit except SIGKILL is stronger than the implementation.

**Fix:** Establish a precise set of supported terminal modes and termination signals, restore them reliably, and test the resulting terminal state. Checking that a handful of escape sequences were emitted is insufficient.

### 6. An update can end terminals that were never identified to the person

`kept.rs:220–233` · `quit.rs:29–31, 85–96`

Start nine terminals in an incompatible supervisor. The update question names eight and says “and 1 more.” Accepting it terminates all nine.

The ninth could be the only consequential build. The person has no way to inspect it in that question. An older protocol without child information can also produce several indistinguishable entries named “a terminal.”

Use a scrollable list with stable distinguishing identifiers before offering destructive replacement. The generic quit-alert truncation helper is insufficient for requirement 2.

### 7. A failed supervisor connection can silently disable persistence

`kept.rs:191–209, 259–263` · `state.rs:918–940` · `lib.rs:1138–1151`

`open()` successfully connects and discards the client. It then asks `Terminals::connect()` to create another connection.

**Sequence**

1. The first connection succeeds.
2. The daemon ends before the second connection.
3. The second connection takes the `ClientError::Connect` branch.
4. Tervin opens local terminals with `notice: None`.

The same race exists after `start()` observes a successful socket connection. Failure to resolve `current_exe()` also takes the silent path.

This breaks requirement 6. Retain the successful client and make every failure under an enabled persistence preference produce the promised notice.

## P2 — User-visible correctness problems

### 8. Switching persistence off can leave it on indefinitely

`lib.rs:1138–1143` · `kept.rs:96–107` · `ui/src/surfaces/settings/keptterminals.tsx:52–64` · `ui/src/lib/strings.ts:3446–3450`

Turn the switch off, quit normally with a kept shell, and relaunch. The existing supervisor answers, so the application uses it for **new** terminals too. Repeat and it remains in use indefinitely.

With “Reopen last session” disabled, this also creates terminals which subsequent launches will never restore into the workspace.

The plan explicitly permits using an existing supervisor. The setting and changelog promise considerably more. Either separate restoring old panes from deciding where new ones spawn, or describe the switch accurately as controlling automatic startup.

### 9. Split keyboard sequences break the advertised detach chord

`attach.rs:369–396`

Feed `Typed::next()` these successive reads:

```text
ESC [ 9 2 ;
5 u
d
```

Together they represent the supported kitty Ctrl-Backslash sequence followed by `d`. The first incomplete sequence is immediately classified as `Other` and forwarded. The remaining bytes are forwarded too. Attachment continues.

PTY reads have no key boundaries. The test at `attach.rs:457–472` supplies complete escape sequences only.

Buffer incomplete sequences across reads, with a bounded policy for a standalone Escape.

### 10. A local fallback pane loses control-socket functionality when it needs it

`state.rs:970–983, 1029–1040` · `peer.rs:58–62` · `ctl.rs:1663`

Lose the daemon, make its restart fail, and open a fallback pane. With control access restricted to processes started by Tervin, run a control command from that pane.

`pane_children()` asks the unavailable daemon first. It includes local children only inside the successful result of the daemon query. Consequently the caller cannot be established even though its child identity is locally available.

The quick terminal has the same problem while the daemon is unavailable.

### 11. The seven-day policy is described as per-terminal but implemented per-supervisor

`daemon.rs:298–319, 349–365` · `ui/src/lib/strings.ts:3448` · `docs/USER-GUIDE.md:86–87`

Leave terminal A hidden for eight days while terminal B remains connected. A survives because every connected client refreshes the same `last_client` timestamp.

The underlying policy is unchanged. The new user-facing description incorrectly promises that individual unseen terminals expire.

## P3 — Smaller issues

- `cli.rs:353–359, 1486–1490, 1547–1550` — The generated usage and manual synopsis omit the optional ID. A malformed invocation prints `usage: tervin attach` without explaining the valid attachment form.
- `commands.rs:14115–14126` — After choosing to keep an incompatible supervisor, the window uses `SupervisorKind::Window`. Its old running terminals are consequently omitted from load attribution without a lower-bound warning.
- `docs/USER-GUIDE.md:93–94` — Commands typed through attach can still produce Blocks when a connected application is receiving the same live shell integration stream. The CLI itself creates no Blocks, but the window can.

## What was already there

These are existing defects or limitations that become substantially more important when supervision is the default.

**P1 — Concurrent reconnections can strand a live pane.**  
`state.rs:728–739, 1095–1109` · `crates/terminal-core/src/daemon/client.rs:865–875`

After a disconnect, two simultaneous pane opens can each observe the dead client, connect separately and overwrite the shared client. One pane is spawned through the displaced connection. Once that connection drops, its watcher is deliberately suppressed. Subsequent writes use the winning connection, which has no sink registered for that pane.

The original reconnection implementation already had this race. Automatic restarting makes it easier to encounter. Serialize reconnection and restart, with a second check after acquiring the lock.

**P2 — A second relaunch loses the association with an unvisited tab.**  
`ui/src/lib/store.ts:6638–6651` · `ui/src/lib/session.ts:422` · `ui/src/surfaces/terminal/TerminalSurface.tsx:100–128`

Open two tabs with running shells, quit, reopen, leave the second tab unvisited, allow a session save, then quit and reopen again. The unvisited tab held only `attachId`. The snapshot saves only `backendId`. Its original shell remains in the supervisor, but selecting the tab now starts a fresh shell.

The new Settings list and CLI make the old shell discoverable. Its original workspace association is gone.

**P2 — An unreadable supervisor inquiry can hold up the main thread indefinitely.**  
`crates/terminal-core/src/daemon/inquiry.rs:40–49, 110–132` · `quit.rs:106, 284`

The existing client used a blocking socket connection. The new inquiry additionally treats its one-second timeout as a per-read timeout. A supervisor that repeatedly supplies unrelated complete control messages, or slowly supplies a partial line, can keep the quit inquiry waiting indefinitely. There is no overall deadline. The existing `probe_daemon` at `state.rs:631–661` demonstrates the stronger bound needed here.

**Existing environment limitation.** An already-running protocol-8 supervisor launched by the earlier CLI inherited its launch environment. The new environment allowlist cannot remove that process's old variables. A Finder-launched application connecting to it can still give shells variables absent from Finder's environment. The new spawn implementation improves this for freshly started supervisors.

## Coverage of the eight requirements

| Requirement | Assessment |
|---|---|
| 1. Lost connection and live-pane honesty | Existing event separation preserved. Concurrent reconnect remains unsafe. |
| 2. Consent before ending incompatible supervisors | **Fails** — findings 1, 2 and 6. |
| 3. Finder shell parity | Fresh-supervisor implementation looks reasonable. Existing-supervisor limitation remains. |
| 4. No new secret-bearing persistence | **Fails** — finding 3. |
| 5. Attach restores its terminal and preserves the shell | **Fails** — findings 4 and 5. Ordinary detach correctly avoids sending `Close`. |
| 6. Local fallback with a notice | **Fails** — finding 7. |
| 7. Private socket, no login item | Existing permission mechanism retained. No login item introduced. |
| 8. Quit and post-relaunch management | Happy path implemented. Destructive targeting and repeated restore need correction. |

The most important missing tests are concurrent restart, replacement while confirmation is outstanding, attachment inside a recording Tervin pane, blocked terminal output during termination, and two consecutive restores with an unvisited tab.

The quit test at `tests/quit_question.rs:42–45, 114–129` verifies the third button's presence and keyboard equivalent. It never selects `QuitAndEndTerminals` or verifies the resulting process termination.

**Verdict: fix first.**
