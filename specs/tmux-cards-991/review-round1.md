# Review round 1: command cards in tmux tabs (#991)

- **When**: 2026-12-28.
- **Commit**: `e6938f92`, against `f18a9d34`.
- **Command**: `codex exec --sandbox read-only --ephemeral -m gpt-6.3-astra -c model_reasoning_effort=high`, from the worktree root. One round; what was changed after it was not reviewed again.
- **Verdict**: DO NOT SHIP.

## What was done about each finding

| Finding | Done |
|---|---|
| 1. Replacing the placeholder can kill another window | Fixed: nothing is replaced any more. The first pane waits for a private file and becomes the shell. `a_session_started_here_has_the_hook_in_its_first_window_and_ends_nothing_beside_it` |
| 2. The setup line can submit somebody else's input | Narrowed. A linked window or grouped session is refused, a field tmux does not know is refused, and tmux types the line only if who is attached, the mode, the program and the cursor are as they were just read, in one step. Text that a program put at the prompt through tmux's socket before the offer, without attaching, can still pass for part of the prompt; the plan and SECURITY.md say so. `a_shell_tmux_already_had_is_left_alone_until_its_line_is_pressed` |
| 3. Installed hooks expose the secret to children | Fixed for tmux: the generated startup file is always used there, so the file is read before the person's own files run, `set -a` included. Tested with the hook installed as well. The same weakness in an ordinary pane was there before and is reported, not changed. |
| 4. Setting up the same shell twice duplicates commands | Fixed in the line itself, so for `ssh` too. |
| 5. Reopening a live pane discards its recording | Fixed: the first recording is closed, with its Block, before the second begins. `a_pane_opened_again_while_a_command_runs_goes_on_being_recorded` |
| 6. A respawned pane inherits the recording | Fixed: a pane is its name and its process. `a_pane_whose_shell_was_replaced_is_another_pane`. tmux says it within about a second, and what is printed in that time still goes to the old Block. |
| 7. Evidence of missed commands can disappear | Fixed, and a single unused number is not taken for a missed mark. |
| 8. A mark across the capture boundary shifts cards | Fixed: the half that was read is dropped. No test splits a mark there. |
| 9. Live events can overtake the opening | Fixed. `a_command_that_starts_before_the_window_knows_the_pane_is_open_still_gets_its_card` |
| 10. Losing sight reports a duration and announces an end | Fixed: no duration, and the window lets go of the command before its Block is closed. |
| 11. Attaching runs `update-environment` | Was there before. Not changed; reported. |
| 12. Wrong configuration or folder | `HOME` is now taken from tmux's environment. The first window no longer goes through `tmux_quote`. Its dropping of control characters was there before; reported. |
| 13. Completions menu | Fixed: refused in a tmux pane, with its own sentence. |
| 14. bash text beside another line's exit code | Was there before, in every pane; reported. |
| 15. Output beside an alternate-screen change | Was there before, in every pane; reported. |
| P3s | A host's shells are no longer in the registry. The plan names `wait-block` and a Task's findings, and a set-up shell's Block no longer verifies one. The redraw exception, `login_shell` and the silent ten-second timeout are as they were. |

Everything below the rule is Codex's answer, verbatim.

---

# Design and correctness review

Reviewed `f18a9d34..e6938f92` against the repository rules and the implementation. This was a static review. I did not edit files, build, run tests, or start tmux.

**Three P1 findings block shipment.** The most serious can destroy an existing window in the person's tmux.

Paths below are relative to `crates/tervin-app/src` unless otherwise qualified.

## P1 — Data loss, security and consent

### 1. Replacing the placeholder can kill somebody else's window

`tmux_cc.rs:308–311,480–486` · `tmux_cc/follow.rs:250–269`

`replace_first` asks which window is current after attachment and several intervening commands. It then uses `new-window -k` against that window's session and index. It never establishes that the window still contains only its placeholder.

**Reproduction:** Configure an `after-new-session` hook that opens and selects an editor window. Create a session through Tervin. The replacement can kill that editor window. Another client splitting the placeholder window before replacement also loses its new pane.

Window renumbering between the query and replacement creates another opportunity to kill the wrong window. The ten-second placeholder timeout offers no protection.

The replacement needs an identity established at creation and a server-side check that the disposable pane is still the only thing being replaced. Avoid destructive window replacement where possible.

### 2. The approved setup line can submit somebody else's input

`far_shell.rs:106–113,150–175` · `tmux_cc/cards.rs:425–445` · `tmux_cc.rs:672–679` · `crates/session-manager/src/tmux_control.rs:959–970`

The foreground, client count and mode checks are a snapshot. The subsequent input lock serializes Tervin's writes alone. The actual write queues several independent `send-keys` commands and ignores their replies.

**Reproduction:** Link a window into sessions A and B, with one client attached to each. In A, press Control-C at a zsh `%` prompt and obtain the setup offer. In B, type `echo other && echo %` without Return. Wait for the quiet interval and approve the offer in A.

`session_attached` can still be one. The externally typed text never reaches `Far::written`, and its final `%` passes the prompt test. The setup line's Return submits the combined input.

See `crates/block-engine/src/far.rs:169–187,199–253,354–362`.

Even without linked windows, another client can change the foreground program between the last check and the queued write. Empty synchronization and mode fields also pass as safe.

### 3. Installed hooks expose the signing secret to children

`tmux_cc/cards.rs:191–199,233–245` · `crates/shell-integration/src/lib.rs:189–209,306–317,381–387` · `crates/shell-integration/assets/tervin.bash:25–39`

The installed-hook branch skips the generated startup file that consumes the key early. Installation is inferred from the application's startup files, which may differ from tmux's.

**Reproduction:** Install the bash hook in a profile containing `set -a` before the appended integration line. The key halves are assigned while automatic export is enabled. The external `rm` at line 27 inherits them before `export -n` at line 39.

More generally, any child started before the installed hook inherits the path to the still-readable key file. A login bash that never sources the detected `.bashrc` leaves that path available indefinitely.

The underlying installed-hook weakness predates this change. This change extends it to tmux.

## P2 — Incorrect records and claims

| Finding | Concrete sequence and location |
|---|---|
| **4. Setting up the same shell twice duplicates commands.** | Set up an existing zsh, detach, reattach, set it up again, then run `echo once`. The old hook registrations survive. The new setup appends the same function names again, and both invocations use the new token. The second execute mark closes the first Block with unknown status and opens another. `tmux_cc/cards.rs:311–316`, `crates/shell-integration/src/set_up.rs:24–36`, `crates/block-engine/src/builder.rs:1069–1085`. The non-idempotent setup line predates the change. |
| **5. Reopening a live pane discards its recording.** | Open a signed pane, start `sleep 30`, then call `tmux_cc_open_pane` again with the same pane ID. The first recording still owns the signer, so the second gets no signer. The map insertion drops the first builder without closing its Block. A second connection likewise remains unsigned after the original owner detaches. `tmux_cc/cards.rs:119–130,469–480`, `tmux_cc/follow.rs:902–913`. |
| **6. A replacement shell inherits the previous recording's state.** | During a signed command, use tmux's `respawn-pane -k` to replace the process in the same pane. Its pane ID survives. The old builder can append the replacement shell's prompts and output to the previous command. `tmux_cc/follow.rs:428–439`, `tmux_cc/cards.rs:300–309,335–350`, `crates/block-engine/src/builder.rs:1598–1605`. |
| **7. Evidence of missed commands can disappear.** | Detach, run a command elsewhere, then reattach. Have the shell redraw a fresh prompt before the capture completes. `unseen` advances the counter and observes a gap without seeing an execute mark. `take` unconditionally consumes the gap flag. The next Block receives no warning. `tmux_cc/cards.rs:103–129,301–306,353–358`. |
| **8. A marker spanning the capture boundary can shift subsequent cards.** | Deliver command metadata and the beginning of a signed execute OSC before capture, then its tail afterward. The unseen assembler retains the partial OSC but discards the metadata. The live builder can start an unnamed Block while xterm receives only the tail and cannot register its row. Subsequent ordinal pairing is displaced. `tmux_cc/cards.rs:111–112,345–368`, `tmux_cc/follow.rs:889–913`, `crates/terminal-core/src/pty.rs:712–731`, `ui/src/components/TerminalPane.tsx:5851–5876,6672–6700`. |
| **9. Live events can overtake pane initialization.** | Let another client run a command immediately after capture, before the open promise resolves. The output callback already accepts marks and bytes, but the start and finish listeners reject events until `backendPaneId` is assigned. This can also displace subsequent cards. `ui/src/components/TerminalPane.tsx:4656,5590–5605,5851–5853,6076–6077,6382`. |
| **10. Losing sight reports a duration and can announce completion.** | Start `sleep 60`, switch tabs and detach after two seconds. The record receives an end timestamp and a two-second duration. If persistence finishes before the connection event clears the running registry, the accessibility announcement says the command finished with unknown status. `crates/block-engine/src/builder.rs:640–650,1724–1729`, `commands.rs:1672–1680,2660–2663`, `ui/src/lib/store.ts:8764–8797`, `ui/src/App.tsx:2202–2213`. |

## P2 — Launch and downstream behavior

### 11. Attaching can change the person's session environment — pre-existing

`crates/session-manager/src/tmux_control.rs:1310,1317`

Both attach commands omit `-E`. With `SSH_AUTH_SOCK` in `update-environment`, attaching from a process with a different value can replace the session's value. An absent value can cause its removal.

The claim that the session environment remains unchanged therefore fails independently of the new per-window `-e` handling.

### 12. Startup can read the wrong configuration or start in the wrong folder

- **New.** Give the tmux session a different `HOME` and leave `ZDOTDIR` unset. The zsh injection falls back to Tervin's home, loading the wrong startup files and potentially redirecting history there. `tmux_cc/cards.rs:206–223`, `crates/shell-integration/src/injection.rs:270–275,293–304`.
- **Pre-existing, newly used for first-window replacement.** Create directories named `a<TAB>b` and `ab`. Opening a window from the former can start it in the latter because `tmux_quote` silently removes control characters. `tmux_cc/follow.rs:255–267,733–744,965–967`.

### 13. Explicit completions escape the tmux exclusion

`ui/src/components/TerminalPane.tsx:1649–1662,3754,3831–3833,6744–6754` · `ui/src/App.tsx:4665–4674` · `ui/src/components/CompletionMenu.tsx:117–120,143–146,204`

After a signed tmux prompt, type `git che` and press ⌘E. The explicit menu reads the command line and requests local shell completions. Selecting a result can write it into the pane.

The automatic Tab path excludes tmux. The explicit menu does not. This existing reader becomes reachable through the new signed prompt handling.

### 14. Bash can assign the previous command's text to the next exit code — pre-existing

`crates/shell-integration/assets/tervin.bash:401–422`

With `HISTCONTROL=ignorespace`, run `echo ok; true`, followed by ` echo ok; false` with a leading space. The second command's first simple command matches the previous history entry's prefix. The hook can retain the previous full command and record the second command's failure against it.

### 15. Alternate-screen boundaries can lose ordinary output — pre-existing

`tmux_cc/cards.rs:345–350` · `crates/block-engine/src/builder.rs:920,1545–1550`

Deliver a normal output line followed by entry into the alternate screen in one output notification. The builder applies the final screen mode to the whole chunk and can discard the ordinary line. Entry and exit in the same chunk can instead retain fullscreen redraws as command output.

## P3 — Smaller discrepancies

- **Replay exception, pre-existing.** The latest signed prompt-end mark can count again after reattachment. `crates/terminal-core/src/marks.rs:159–169` deliberately permits redraws, and `pty.rs:542–546` preserves that state. It cannot itself start another Block.
- **Bash login semantics, pre-existing.** The generated `--init-file` sources login profiles, but `login_shell` remains false and `.bash_logout` does not run. `crates/shell-integration/src/injection.rs:393–395,444–459`.
- **`ctl` wording is too broad.** A known stored signed tmux Block ID also works with `wait-block`, through `ctl.rs:2599–2605,2621–2623`. The plan acknowledges stored reads but excludes waits.
- **Host isolation is incomplete.** Local and remote follow connections share the signer registry, keyed by server PID, start time and pane ID. Remote disappearance can forget a matching local signer. `tmux_cc.rs:315–323`, `tmux_cc/follow.rs:206–222,435–437,845`.
- **Open timeout is silent.** A missing capture callback becomes a successful `None` after ten seconds, indistinguishable from an intentionally unrecorded pane. `tmux_cc/cards.rs:499`.

## Properties that hold

| Property | Assessment |
|---|---|
| **A. Ordinary signed command replay** | The shared signer retains its high-water count across detach, and exclusive ownership prevents two simultaneous signed recorders. The normal launch command contains the key-file path alone. |
| **B. Server configuration** | I found no new server or session option or hook mutation. The attachment environment exception is finding 11. |
| **C. Capture and exit status** | Captured screen text bypasses the Block builder. Losing sight supplies no exit code, including for `exit`. The timing and announcement problems remain. |
| **D. Automation** | Separate pane storage and the event allowlist keep triggers, workflow and notebook execution, origins, ledger dispatch, checkpoints, clipboard requests, agent status and backend notices out of the recording path. |
| **E. Lock ordering** | I found no definite lock cycle or synchronous command waiting for its own reader. Reply callbacks run after releasing the queue lock, and `let_go` checks routes outside the recording-map lock. |
| **F. Ordinary launch** | Apostrophes are escaped, directory format characters are doubled, and a refused `-e` launch retries without integration. A timeout does not retry and create a second window. |
| **G. Existing paths** | Host launches and live recording are filtered out. Task runs and kept shells retain their previous byte-only opening path, subject to the shared-registry concern above. |

One additional reader missing from the plan's table is **Task finding verification**. `reviewers.rs:711–724` and `lane_findings.rs:71–96` can promote a candidate to Verified using a matching failed signed tmux Block in the checkout. That is consistent with the existing observed-failure rule, but it means these Blocks can change the Task board even without a ledger entry.

The release blockers are the destructive placeholder replacement, the gap between consent and delivery, and the secret handoff. The recording lifecycle also needs a single owner and an explicit boundary between captured history and live command events.

DO NOT SHIP
