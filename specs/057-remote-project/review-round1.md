# Review — spec 057, slice 1

**Verdict: NO-GO.** The implementation has a sound basic structure, but there are blockers involving session identity, recovery records, connection ownership, resource limits and the honesty rule.

I reviewed `git diff HEAD`, all eight named files, the repository instructions, architecture and specification. This was a read-only review. I made no changes and did not run builds or tests. The reproduction sequences below are derived from the code unless otherwise stated.

For brevity, `shell.rs` means `crates/tervin-app/src/remote/shell.rs`. Other Rust filenames are relative to `crates/tervin-app/src`, except `tmux_control.rs`, which is in `crates/session-manager/src`. UI paths are relative to `ui/src`.

## P1 — Data loss, security and false claims

### 1. A remote window closing can kill an unrelated local shell

**Pre-existing in shared control mode, newly exposed to kept shells.**

`lib/store.ts:6834–6864, 6692–6705, 9725–9733` · `components/TerminalPane.tsx:6462`

1. Open a kept shell.
2. Split the tab using the ordinary split command. Start a local editor with unsaved work in the new pane.
3. Create another window in the remote tmux session, then close the original remote window.

The tab retains its tmux window association after splitting. The `windowClose` handler closes the entire tab, ignoring the specific pane IDs supplied by `tmux_cc.rs:305–330`. Unmounting the local pane closes its PTY too.

Remove only the panes belonging to the reported connection and window. Preserve unrelated splits.

### 2. A lost connection can be announced as a running shell

**Pre-existing fallback in the shared store.**

`commands.rs:2393–2395` · `App.tsx:822` · `lib/store.ts:9742–9767`

Open two Tervin windows, attach a kept shell in A and lose its SSH connection. The backend broadcasts the event to both windows. B cannot find the remote pane in its own store, so it falls through to the local tmux message:

> The session and everything in it keeps running under tmux

That is precisely the observation the honesty rule prohibits. The same fallback is possible during attachment before the pane records exist.

Carry the connection's host identity in the event and ignore events belonging to another window.

### 3. A late pane-open response can undo a disconnect

**Inherited attachment race with new consequences for Reconnect.**

`components/TerminalPane.tsx:5015–5033, 6328–6339` · `lib/store.ts:7327–7344, 9596–9605` · `components/KeptShells.tsx:204–225`

Drop SSH after `tmuxCcOpenPane` dispatches its capture but before its promise resolves. The store can record the loss, while the pane listener skips it because `backendPaneId` is still unset. The late success then calls `markPaneRunning`, which removes `supervisorLost`.

Connections now says **connected**. Reconnect finds the supposedly live pane and merely selects it.

A failed bind is also only printed into the terminal. It does not consistently establish the disconnected state. Make connection termination authoritative over every outstanding bind.

### 4. Checking for overlapping known keys does not establish which key SSH accepted

**Inherited from 045. The implementation meets 045's weaker comparison rule.**

`remote.rs:845–857` · `tmux_control.rs:959–979` · `shell.rs:415–422, 516–526`

Open with known key A. Later, the alias has both A and B in known hosts, and the server presents B. The overlap check succeeds because A remains in the file. SSH can accept B because it is currently trusted.

Reconnect and End therefore proceed without establishing that the authenticated key was among the opening keys. The second connection during Open also starts without another comparison at `shell.rs:390–391`.

Bind the connection to the approved identity or narrow the documented guarantee. [OpenSSH host-key checking](https://man.openbsd.org/ssh_config.5#StrictHostKeyChecking) checks the current trust configuration.

### 5. Preview can have side effects before Open

**Inherited resolver, new consent guarantee.**

`shell.rs:180–189` · `remote.rs:1713–1726, 1740–1742` · `SECURITY.md:177`

Use an SSH configuration with a `Match exec` condition that performs a network reachability check. Press **Show what it does**.

The sheet runs `ssh -G` twice. OpenSSH evaluates matching conditions during that operation, including external commands. A configured check can contact a machine before Open. A stalled helper can also leave preview waiting indefinitely.

The claim that this is always a local, side-effect-free read is too strong. See [OpenSSH `-G`](https://man.openbsd.org/ssh.1#G) and [Match exec](https://man.openbsd.org/ssh_config.5#Match).

### 6. The sheet's environment and connection-sharing guarantees are too broad

**Shared environment handling, new guarantees.**

`shell.rs:228–249` · `tmux_control.rs:384–402, 993–1013` · `SECURITY.md:177`

Two concrete configurations contradict the sheet.

- Configure `SendEnv TMPDIR` and a host that accepts it. `TMPDIR` remains in the SSH child's environment. The sheet promises that no environment variable crosses.
- Configure a jump host with an existing multiplexed connection. The destination's `ControlPath=none` does not apply generally to the independently configured jump host.

The direct destination options for agent, X11 and port forwarding look appropriate. The stronger promise covering arbitrary SSH configuration and every connection does not follow.

There is also a consent discrepancy with `SetEnv`. Changing a configured variable's value between preview and Open leaves the displayed list of variable **names** unchanged, so sheet equality can still succeed.

See [SendEnv](https://man.openbsd.org/ssh_config.5#SendEnv) and [jump-host option handling](https://man.openbsd.org/ssh.1#J).

### 7. The generic settings IPC can overwrite kept-shell identity records

**New.**

`commands.rs:13267–13275, 13324–13367` · `shell.rs:63, 96–114, 140–146, 516–526`

The new `remote.shell:` namespace is absent from `OWNED_PREFIXES`.

Open a shell and save an ordinary settings value of `{}` under that row's key through `settings_set`. The write succeeds. The row subsequently disappears from the list because deserialization fails. A structurally valid but inconsistent record is also accepted without checking its session against the lookup key.

These records determine the host and session on which End operates. Reserve the prefix and validate the identity whenever a record is read.

### 8. End can erase the recovery record while Open is creating the shell

**New.**

`shell.rs:317–344, 390–391, 516–557` · `components/KeptShells.tsx:204–208, 241–275`

1. Pause Open after its recovery row is written, before `new-session` runs.
2. In another window, refresh Connections and press End on that unconfirmed row.
3. tmux reports no such session. End deletes the row.
4. Allow Open to continue.

The remote shell is created. `heard()` silently succeeds on a missing row, and `kept()` subsequently fails. Tervin has lost its recovery record.

The mutex protects individual database operations, leaving the lifecycle exposed. Forget can similarly race an outstanding Reconnect. Use a per-session operation state and conditional database updates, without keeping the database lock across SSH.

### 9. A failed creation acknowledgement can discard a shell that was created

**New.**

`shell.rs:216, 339–346, 368–376`

Use a tmux fixture that successfully creates the detached session but returns a nonzero client status afterwards. The script prints `tervin: not opened`. Open deletes the row and tells the person tmux did not start the session.

Once the creation command has been sent, a failed client status alone cannot establish that the server made nothing. Preserve the unconfirmed row unless absence is established.

### 10. Reconnect and End identify a name, not the original session

**New lifecycle risk.**

`shell.rs:48–60, 415–422, 520–526`

Rename a kept tmux session on the host. Create a different session under its previous name. Reconnect attaches to the replacement. End can terminate that replacement, including unrelated work.

The exact `=name` target correctly avoids prefix matching. It provides no protection against name reuse. Record and verify a session creation identity before treating the session as the original or ending it.

### 11. An unrelated diagnostic can become a false report that the session is gone

**Inherited classification, new destructive consequence in End.**

`remote.rs:561–565` · `shell.rs:466–480, 528–557`

Have SSH print a diagnostic containing `no sessions available`, followed by an authentication failure. If that diagnostic reaches the attach error, `session_gone()` classifies it as a missing tmux session.

For End, an unrelated matching diagnostic combined with a failed `kill-session` can also delete the recovery row.

Only classify absence from an attributable tmux response. SSH diagnostics and unsuccessful communication must remain uncertain.

### 12. Host output can survive in the local workspace snapshot

**Pre-existing shared snapshot behavior.**

`lib/store.ts:9680, 9712–9722` · `lib/session.ts:339–365`

Open a remote pane, add a local split to its tab, and rename the remote tmux window. Save or restore the workspace with session persistence enabled.

The snapshot removes tmux panes but retains the mixed tab and its host-supplied title. The remote name is consequently stored locally and can return above a local shell.

The implementation does exclude remote scrollback from this snapshot. The broader promise that none of the host's output is stored still fails.

### 13. The lifecycle wording promises more than tmux guarantees

**New wording and an existing close-dialog problem.**

`shell.rs:225–226` · `lib/strings.ts:92, 2250–2251` · `App.tsx:3758–3771` · `spec.md:127–129, 166`

Open a kept shell on a machine that terminates user processes at logout. The sheet promises that it keeps running until the person ends it. The specification itself lists conditions under which that is false.

After losing a connection, replacing the tab with a saved layout can also present the existing claim that closing the tab ends its shells. For a kept shell, closing the tab does not establish that.

The Connections hint says nothing connects until Reconnect, although End also connects. These sentences need to describe what Tervin actually observes and does.

## P2 — Broken required behavior

### 14. The listing limit is enforced after expensive allocation

**Pre-existing parsers, incomplete new limit.**

`tmux_control.rs:45, 622–668` · `tmux_cc.rs:410–417` · `remote.rs:1070–1097`

Return a large listing composed of many small rows. Both initial listing functions collect their complete vectors before the 100-item limit is checked. The subsequent status listing independently collects every row and every field without that limit.

A reply under the 128 MiB byte ceiling can therefore consume substantially more memory during parsing. A malformed status row consisting solely of `0` is also sufficient to report Live.

Enforce row and field limits during parsing. Validate the complete status record and the correspondence between windows and panes before publishing an attachment.

### 15. Closing the last pane holds the shared registry lock across a blocking write

**New regression.**

`tmux_cc.rs:594–606, 652–665` · `tmux_control.rs:579–585, 673–675`

Use a control-mode client that stops consuming stdin. Fill its input pipe, then close its last kept pane. The `if let` lookup keeps the connection registry guard alive through `detach()`.

Other connections' writes and exit cleanup require that lock and can stall behind the blocked client.

The existing explicit `detach` method already documents this exact problem and demonstrates the fix. Clone the connection in a separate statement before entering the conditional.

### 16. A host that stops answering can retain the SSH child and worker threads

**Existing asynchronous command behavior, new reliance on it for cleanup.**

`tmux_control.rs:559–585, 595–604, 673–675` · `tmux_cc.rs:507–537, 603–606` · `shell.rs:445–447, 490–510`

Let the host acknowledge attachment and the initial listings, then continue reading commands without answering capture, input or detach requests.

The asynchronous command queue has no outstanding-command limit or reply deadline. Closing the final pane merely dispatches `detach-client`. If no exit follows, the connection remains registered, along with its SSH child, reader and last-heard thread.

A bounded detach deadline followed by a local connection cut is needed. The same cleanup should apply when attachment fails after registration.

### 17. An uncertain Open does not refresh the recovery list

**New.**

`shell.rs:377–387` · `components/KeptShells.tsx:58–68, 162–176` · `components/ConnectionsPanel.tsx:589–596`

Cut the connection after READY and before the creation acknowledgement. The backend correctly retains the row and advises pressing Reconnect in Connections.

The UI error path clears the sheet but never calls `onOpened`. No connection has been registered to trigger the list effect either. The recovery action is missing until another refresh or remount.

Invalidate the list after every Open attempt that might have created a row.

### 18. Some loopback URLs still open on this Mac

**Incomplete new guard.**

`lib/hostpane.ts:45–50` · `components/TerminalPane.tsx:8463–8476`

Click either of these URLs printed in a kept pane:

- `http://localhost.:5173/`
- `http://[::ffff:127.0.0.1]:8080/`

Both pass the current predicate and reach the URL opener. I checked the URL normalization against the JavaScript URL parser.

Normalize trailing DNS dots and classify mapped loopback addresses before allowing the opener.

### 19. Several Git and Review views omit the Mac warning

**Incomplete new coverage.**

`surfaces/review/ReviewSurface.tsx:37–47, 93–96`

Focus a kept shell, then open the commit graph, blame, stashes, launchpad, rebase or checkpoints view.

All six return before the `Changes` component containing `HostNote` is reached. They can display local repository information without the required machine distinction.

Put the note at the common Review surface boundary.

### 20. Programmatic text insertion still reaches a kept pane

**Pre-existing routes outside the new refusals.**

`components/SavedCommands.tsx:85–96` · `App.tsx:4014–4029` · `components/TerminalPane.tsx:1742–1745, 1798–1812` · `commands.rs:2137–2145`

Focus a kept pane and select a saved command containing `echo hello`. Tervin fills the command into the remote shell. The saved-command route deliberately omits Return, but the separate `terminal.sendText` binding accepts text with Return and can submit it.

Both reach the ordinary typing route without a dispatch origin or trigger match.

The specific new `ctl`, trigger and workflow checks look reasonable by inspection. The broader requirement that Tervin itself puts no line there needs an explicit distinction between physical input and generated text.

### 21. A valid folder can open in the wrong directory

**New.**

`shell.rs:164–168, 214–220`

Choose an existing directory for which the account lacks search permission. The directory test can succeed while changing into it fails. tmux can fall back to the home directory or `/` during spawn, and Tervin still records the selected folder. See [tmux's spawn implementation](https://github.com/tmux/tmux/blob/master/spawn.c).

A directory with a trailing space is also silently changed by `trim()`.

The ordinary shell quoting, doubled `#` and trailing semicolon handling look deliberate and consistent with the supplied fixture. The remaining problem is establishing that the requested directory was actually used.

### 22. The new shared limits change 045 behavior

**New compatibility regression.**

`tmux_cc.rs:410–417` · `remote.rs:2158–2160, 2191–2229, 2249`

Reconnect a previously working host Task whose tmux session contains 101 windows or panes. It now fails the same `spec.via.is_some()` check as a kept shell.

The shared script reader also introduces a 1 MiB stdout cutoff for Tasks, while Tasks pass `None` for the deadline. The cutoff kills the client without explicitly reporting truncation, and a continuously writing stderr stream can still prevent completion.

The safety limits are reasonable goals. Their effect on 045 needs an explicit compatibility decision and regression tests.

## P3 — Smaller issues and evidence gaps

- **The kept-shell list omits identifying information.** `components/KeptShells.tsx:215–225` never displays the host fingerprint, relegates the session name to a tooltip and repeats “connected” instead of showing the last-heard time. Compare `spec.md:213–215`.
- **The million-pane test supplies 101 panes.** `crates/tervin-app/tests/kept_shell.rs:601–618` establishes the threshold, without testing allocation behavior under a genuinely large listing.
- **The byte comparison is partial.** `kept_shell.rs:294–301` compares creation stdin and the attach command line. It does not inspect the attach connection's subsequent control commands.
- **The refusal test overstates its coverage.** `crates/tervin-app/tests/external_control.rs:1550–1557` calls the shared step-location check once. Exercise a real trigger dispatch and a workflow submission separately, including the user-visible refusal.
- **The restart test is a window recreation.** `kept_shell.rs:168–172, 328` reuses the store. A disk-backed reopen after interruption between the individual creation steps would establish the recovery guarantee more convincingly.

## What I would require before approval

1. Make session identity, recovery-row transitions and connection ownership reliable across concurrent presses, windows and interrupted operations.
2. Make every disconnect path preserve uncertainty, including delayed IPC responses and non-owning windows.
3. Resolve the SSH consent and identity guarantees, and reserve the new persistence namespace.
4. Bound parsing, pending commands and cleanup independently of host cooperation.
5. Close the mixed-tab, localhost, local-repository and generated-input gaps.
6. Demonstrate those cases against the real loopback fixture and the existing 045 suite.

The strongest part of this implementation is the decision to persist the intended session before sending the creation command, combined with the READY boundary and re-composition of the sheet at Open. Those are worth retaining. The lifecycle around them needs another pass before the feature can safely ship.

**NO-GO.**

---

# What was done

"Before" marks what the code already did before this change.

| Finding | Settled |
|---|---|
| 1 (before) | Fixed: only the panes tmux named are closed. `a_window_closed_on_the_host_takes_its_own_pane_and_not_a_local_one_beside_it` |
| 2 (before) | Fixed: a window that holds no such connection says nothing. `a_window_that_never_held_the_connection_says_nothing_of_its_end` |
| 3 (before) | Fixed, both orders. `an_answer_to_the_open_that_arrives_after_the_loss_does_not_undo_it`, `a_connection_that_ended_before_its_panes_were_drawn_is_drawn_as_lost` |
| 4 (before) | Not changed: FR-005 asks for 045's check. SECURITY.md now says that another key accepted since is accepted here. Refusing one would lock a shell out after `ssh` itself adds a host's other keys |
| 5 (before) | SECURITY.md corrected: a `Match exec` runs at a preview |
| 6 | Fixed: the sheet shows `SendEnv` and `SetEnv` as written, values too, and says that a jump host follows the person's config. `the_sheet_says_what_the_persons_own_ssh_config_sends_or_goes_through` |
| 7, 8 | Fixed: the rows are reserved and checked, and one press at a time acts on a shell. `a_shell_being_opened_is_neither_ended_nor_forgotten_and_its_row_is_this_modules` |
| 9 | Fixed: tmux is asked whether the session is there. `a_shell_that_was_made_is_kept_when_tmux_reports_a_failure` |
| 10 | Not changed: it takes someone with the same account giving another session a name of 48 random bits. SECURITY.md says so |
| 11 | Fixed: whole sentences of tmux's, and at End only what tmux itself wrote. `a_banner_about_sessions_is_not_tmux_saying_that_one_is_gone` |
| 12 (before) | Fixed: a tmux window's name is not saved. Same test as 1 |
| 13 | Fixed: the sheet, the hint and the closing question say less |
| 14 | Fixed: rows are counted before any is read, and a row of the wrong shape is refused. `a_host_that_answers_the_script_without_end_or_lists_a_million_panes_is_refused` |
| 15, 16 | Fixed: the last pane's closing kills the client outside the lock and waits for no answer. A client blocked in a write from this Mac can still hold its own connection, as before |
| 17 | Fixed. `an_open_tervin_heard_no_answer_to_is_listed_at_once` |
| 18 | Fixed. `localhost_printed_by_a_shell_on_a_host_opens_nothing_on_this_mac` |
| 19 | Fixed: the note is on every Review view |
| 20 (before) | Not changed: a saved command is filled in and not run, and a key the person bound to send text is their typing (FR-008) |
| 21 | Fixed: the folder is entered before the session is made, and is sent as typed. `a_folder_reaches_the_host_as_one_word_and_a_missing_one_makes_nothing` |
| 22 | Kept on purpose, see plan.md; the cut-off now says why |

Of the smaller ones, the list now shows the session and host key, and the million-pane test sends two million
rows. The others stand: the attach's own commands are not compared byte for byte, the trigger and the step are tested at the check both share, and a relaunch is tested on the same store.
