# Codex review of the built diff, one round (2026-12-28)

`gpt-6.3-astra`, high effort, read-only, on commit 80369e5b. What was done about each comes first, the
review as it was written after it.

| Finding | Done |
|---|---|
| P1 1, tmux's words read as Tervin's flags | Fixed: the stand-in is dispatched before any flag is looked for (`any_other_call_is_the_persons_own_tmux_with_its_streams_and_its_status`). The scan itself is older and still there for the other `tervin ctl` verbs |
| P1 2, a pane word with no target behind a flag or a `;` | Fixed: every command of the line is read, after tmux's own flags (`a_call_naming_a_teams_pane_that_is_not_understood_is_refused_and_not_passed_on`). Narrower than it sounds: a command string the real server runs by itself is not read |
| P1 3, a split starts the default profile's agent | Fixed for `split-pane` and teams: it is held, as a window's first pane is (`a_split_nobody_pressed_for_holds_a_default_profile_that_starts_an_agent`). Older, and `open-tab` still does it |
| P1 4, the cap's root taken for the team's owner | Fixed (`a_team_led_from_a_pane_another_opened_counts_for_that_one_and_is_reached_by_its_own_lead`) |
| P1 5, an alias redefined in the pane | **Not fixed.** Older, in every `send-text --submit`; a member's start inherits it |
| P2 6, switch-off leaves a waiting start alive | Fixed (`a_start_approved_after_the_setting_was_switched_off_is_not_sent`) |
| P2 7, a pane opening during switch-off puts the stand-in back | Fixed with one lock; the race itself has no test |
| P2 8, a changed HOME | Fixed: the program is told its folder (same test as 1) |
| P2 9, a cleared TMUX | Fixed (same test as 1) |
| P2 10, a close takes the keyboard | Fixed, also for `close-pane` (`closing_the_pane_beside_the_focused_one_leaves_the_keyboard_in_the_composer`) |
| P2 11, a pane whose shell never started | Fixed (the same test as 4, on the count; the failing spawn itself was not driven) |
| P2 12, words read too widely or too narrowly | Fixed, all three |
| P2 13, words that are not UTF-8 | Fixed (same test as 1) |
| P2 14, scope | PowerShell and nushell are no longer handed the variable, and a Tervin started by such a `claude` drops both folders. A real tmux started at the prompt still inherits the folder holding `claude`, which adds nothing inside a tmux |
| P3 | The numbers have no upper end now; the verb's limits say it needs the switch; an uncertain start says so on standard error. A token registered twice is older and was left |

---

## P1

1. **A tmux argument can make Tervin delete a file.** `crates/tervin-app/src/main.rs:41,69,90`, `daemon.rs:125–129`, `crates/terminal-core/src/daemon/server.rs:220–228`. Consider `tmux send-keys -t work -l -- --tervin-daemon notes.txt`, where `notes.txt` is an existing regular file in a writable directory. Tervin scans every argument for its daemon flag before dispatching `agent-team`. The daemon treats the filename as its socket, fails to connect to it and removes it. `--tervin-hook` similarly diverts arguments into the hook client. The argument scanning predates #1027. The wrapper newly exposes it to tmux calls. **High confidence.** I verified the hook diversion, and inspected the destructive path without executing it.

2. **Targetless destructive commands can reach the person's real tmux.** `crates/tervin-app/src/ctl/stand_in.rs:134–150,178–195,582–585`. From wrapped Claude, `tmux -u kill-pane` or `tmux list-panes \; kill-pane` reaches the real server. The guard checks only the first word for a pane-changing command. The fallback removes `TMUX`, so the real server can destroy the person's current pane, including its running process. **High confidence.** Both returned 127 with tmux absent from PATH, while plain `kill-pane` was correctly refused with 1.

3. **Opening a split can launch an agent before approval.** `ui/src/lib/ctlsplit.ts:30`, `ui/src/App.tsx:976,3832–3841`, `ui/src/lib/store.ts:5390–5397`, `ui/src/components/TerminalPane.tsx:5383–5385,5441`. Set the default terminal profile to run `claude`, open a login-shell pane explicitly, and request a team split. The new pane immediately runs the default profile's Claude. No member start or approval is required. The window's first-pane path already protects against this with `heldIfAgent`, but socket splits skip it. The intended member start will subsequently lack a shell prompt. **High confidence. Pre-existing in `split-pane`.**

4. **The split cap's accounting root is incorrectly used as the team owner.** `crates/tervin-app/src/ctl/splits.rs:57–60,109–116,141–164`, `ctl/teams.rs:129–139`. Let A open B through ordinary `split-pane`. Start Claude in B and have it open C through `agent-team`. C is recorded under A. B's `opened` times out, while A can list, rename, close or request a start in C, which A never opened through the team verb. The same happens when a member opens another team. The shared cap needs a separate owner field. **High confidence.**

5. **The approval and deny rules can assess a different command from the one executed.** `crates/tervin-app/src/ctl.rs:861,3120–3135,3282–3290`, `src/lib.rs:157–173`, `src/ctl/ask.rs:737–754`. Have Tervin cache `alias job='printf original'`, then redefine that alias in the member pane as `alias job='printf changed'`. Submit `job` with a deny rule for `printf changed`. The gate and approval see `printf original`, while the shell receives `job` and executes the changed expansion. **High confidence. Pre-existing in `send-text --submit`.**

## P2

6. **Turning teams off does not stop outstanding operations.** `crates/tervin-app/src/commands.rs:14932–14941`, `ctl/teams.rs:100,225–234`, `ctl/ask.rs:632–647`. Request a member start, turn off agent teams while leaving external control on, then approve the outstanding request. The command still runs. A start waiting for its first prompt can even produce a new approval after switch-off. Only the external-control switch is rechecked. **High confidence.**

7. **Concurrent pane creation can undo switch-off.** `crates/tervin-app/src/ctl/stand_in.rs:357–362,371–375,406–413`, `commands.rs:14932–14940`. A pane creation reads the setting as on. Switch-off removes `tmux` and stores off. The pending pane creation then writes `tmux` again. An existing shell's wrapper now sets `TMUX` even though the switch reads off and the socket refuses team operations. **High confidence in the race.**

8. **Changing HOME can make the stand-in execute itself indefinitely.** `crates/tervin-app/src/ctl/stand_in.rs:322–339,450–453,557–565`. From wrapped Claude, run `HOME=/var/empty tmux list-sessions`. The stand-in computes its identity and excluded PATH directories from the new HOME. It consequently fails to recognize itself, retains its actual directory in PATH and resolves itself as the real tmux. **High confidence.** I verified the identity mismatch separately without entering the repeated execution.

9. **Clearing `TMUX` disables the protection for numbered panes.** `crates/tervin-app/src/ctl/stand_in.rs:450–454`. From wrapped Claude, `TMUX='' tmux capture-pane -p -t %9100001` reaches fallback before `mentions()` runs. The same call with the original variable is refused. **High confidence, reproduced** with the existing binary.

10. **Closing an idle member can take the keyboard from the composer.** `ui/src/App.tsx:1005`, `ui/src/lib/store.ts:6960–6966`, `ui/src/components/TerminalPane.tsx:7179–7184`. Split the active lead, leave the lead active, focus the composer, then have the lead close its idle member. Collapsing the split remounts the active lead, whose effect focuses the terminal. The `holdingKeyboard` protection used when splitting is absent when closing. **Medium-high confidence. Pre-existing in `close-pane`.**

11. **A successful split can name a pane whose PTY never started.** `crates/tervin-app/src/commands.rs:550–590`, `ctl/splits.rs:125–137`, `ctl/teams.rs:136–145`. Configure a default profile whose executable is missing, then split. `opened()` publishes the pane ID before the PTY spawn. On spawn failure the pane is forgotten, but the reservation still contains its ID. The client can receive a successful split and then fail every operation on it. The registration order predates #1027. **High confidence.**

12. **The parser intercepts unrelated tmux calls and rejects a planned team call.** `crates/tervin-app/src/ctl/stand_in.rs:122–129,154–174,276–296`. I reproduced all three cases.

   - `tmux set-buffer tervin-agent-team-notes` is refused because ordinary buffer data contains the session name.
   - `tmux display-message -p '#{pane_current_path}'` succeeds with an empty line.
   - `tmux select-layout main-vertical`, the spelling in `specs/agent-teams-1027/plan.md:27`, is refused because the implementation requires an explicit target.

   **High confidence in the behaviour.** The effect on an actual Claude release remains unverified.

13. **Non-UTF-8 arguments crash the stand-in.** `crates/tervin-app/src/main.rs:40`. Passing `set-buffer`, `--`, and an argument containing byte `0xff` panics during `std::env::args()` before fallback. I observed exit 101 in the debug binary. The argument conversion predates #1027, which newly puts it between tmux and its callers. **High confidence, reproduced.**

14. **The wrapper directory and configuration variable can escape their intended scope.** `crates/tervin-app/src/commands.rs:508–513`, `ctl/stand_in.rs:344–348`, `crates/shell-integration/assets/tervin.zsh:441–443`. A real tmux started at the pane prompt inherits the `claude` wrapper directory through exported PATH. Starting Tervin itself from wrapped Claude retains the `tmux` directory because `not_inherited()` removes only two variables. PowerShell and nushell receive `TERVIN_AGENT_TEAMS` through the same integration check despite having no hook to consume it. **High confidence in environment inheritance.** I confirmed the exported PATH in zsh.

## P3

- **Pane numbering eventually exceeds the recognized range.** `ctl/splits.rs:106–107` allocates without an upper bound. `ctl/stand_in.rs:34,106–108` stops recognizing numbers at 9,189,999. The 90,000th team reservation produces a pane the stand-in considers real.
- **A split token can be registered twice.** `ctl/splits.rs:125–137` overwrites an existing pane association. Two `pty_spawn` calls carrying the same token leave two shells counted as one. This predates #1027. I found no ordinary UI sequence that submits the same token twice.
- **Capabilities reports the verb as on while teams are disabled.** `ctl.rs:2309`, `ctl/discovery.rs:214–235` derive every verb's availability from the listener alone.
- **An uncertain start is reported as successful.** `ctl/ask.rs:775–781`, `ctl/stand_in.rs:543–548`. When the shell fails to acknowledge receipt, the status detail says execution is unknown, but the stand-in discards that detail and exits successfully.

## Could not check

I reviewed the requested merge-base diff and isolated commit `80369e5b` for #1027. I used the existing debug binary for read-only routing probes and checked zsh environment propagation. I did not rebuild, run the repository suites, start a real Claude team, exercise a live tmux server, or drive the graphical window. Fish was unavailable. The approval, concurrency, focus and PTY lifecycle findings are based on code tracing.