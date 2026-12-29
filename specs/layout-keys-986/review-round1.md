# Review round 1 of layout-keys-986

One read-only Codex run on 2026-12-27 over `3d316723..c481b4e6`, both commits. The answer is below,
unedited, after what was done about each finding. There was no second round.

"#924" is `60782c7d`; "#986" is the commit that adds this file.

| # | Rank | Answer | What was done, and the test that holds it | Commit |
|---|---|---|---|---|
| 1 | P1 | Fixed | The host ends a wait when the pane or its program ends, and the window sends nothing once another shell is in the pane. `a_wait_ends_with_the_program_it_looked_at_and_never_answers_for_the_next_one`, `a_shell_started_where_the_watched_one_ended_is_not_sent` | #986 |
| 2 | P1 | Fixed | The tab is read again once the pane has gone. Where a program changed it meanwhile the old tree is not put back, both changes stay in the history, and a notice says so. `a_pane_a_program_opened_while_the_question_stood_is_kept_and_so_is_its_change` | #986 |
| 3 | P1 | Fixed | A tab close, from redo or from anywhere else, asks again when the tab holds other panes than it asked about. `a_tab_that_gained_a_pane_while_its_close_was_asked_about_is_asked_about_again` | #986 |
| 4 | P1 | Fixed | A pane that mounts because of a split from outside leaves the keyboard be, unless that pane had it. `a_split_beside_the_focused_pane_leaves_the_keyboard_in_the_composer_or_in_that_pane` | #924 |
| 5 | P2 | Fixed | The open panes are listed with the count held, and a pane whose place ran out does not start. `a_place_whose_pane_never_opened_is_counted_and_then_given_back`, `a_pane_that_starts_while_another_is_asked_for_keeps_its_place` | #924 |
| 6 | P2 | Fixed | A shell that starts for a closed pane is closed, whatever opened the pane. A pane whose program ended counts until it is closed, as it still takes its part of the window. `a_pane_closed_before_its_shell_had_started_ends_that_shell` | #924 |
| 7 | P2 | Narrowed | Every acting verb and submitted line asks whether its server has stopped just before it acts, after the audit write. An act already past that check when the switch goes off is still done. `a_split_still_being_answered_when_control_goes_off_opens_nothing` | #924 |
| 8 | P2 | Narrowed | Checked again before the act, on approval, and as the shell starts. `open-tab` has the last check no more than before, and a folder removed between that check and the spawn still falls to the home folder. `a_split_approved_after_its_folder_went_opens_nothing`, `a_pane_whose_folder_went_after_it_was_checked_does_not_start` | #924 |
| 9 | P2 | Fixed | Each wait has a number, in the event, in what the window sends and in what it stops. `the_end_of_an_earlier_wait_leaves_the_next_one_running_and_able_to_end`, `a_screen_sent_for_an_earlier_wait_is_not_read_by_the_next` | #986 |
| 10 | P2 | Fixed | One point, under one lock, decides between a match, a withdrawal and the deadline, and a withdrawal that comes after it says there was nothing to take back. `a_wait_taken_back_as_its_match_is_decided_is_not_answered_yes` | #986 |
| 11 | P2 | Fixed | The host ends the wait as the pane begins to read without echo. `a_password_read_too_briefly_to_be_seen_waiting_still_ends_a_wait` | #986 |
| 12 | P2 | Fixed | The rules are asked again for the folder and host the pane reports then. `a_wait_meets_the_rules_of_the_folder_its_shell_moved_to` | #986 |
| 13 | P2 | Fixed | A tab put back comes to the front, so its terminals are drawn. `a_detach_done_again_brings_its_tab_forward_with_its_terminal` | #986 |
| 14 | P2 | Fixed | The older closes follow a reopened tab to its new ids. `two_closes_in_a_row_come_back_into_one_tab_as_they_stood` | #986 |
| 15 | P2 | Fixed | A flag that takes a value, given twice, is refused by name. `a_word_or_a_flag_tervin_cannot_honour_is_refused_by_name` | #986 |
| 16 | P2 | Fixed | `split-pane` is in the list. `every_ctl_read_verb_is_one_the_cli_defines` | #924 |
| 17 | P3 | Fixed | `lsp` means `list-panes`, and a tmux flag on either is refused by name. The same test as 15 | #986 |
| 18 | P3 | Fixed | Rows behind a Ctrl-b the person bound are left out. `the_key_list_leaves_out_tmuxs_keys_behind_a_ctrl_b_the_person_gave_something_else` | #986 |
| 19 | P3 | Fixed | docs/AGENTS.md and plan.md say which verbs meet the rules | #924 |
| 20 | P3 | Fixed | spec 051 says Q7 is answered and Story 11 built | #924 |

## The answer

I found four P1 issues. Two can leave a running shell outside the visible layout or close one the person was never shown. The other two affect screen sharing and keyboard focus.

I reviewed both commits against `3d316723`, including the surrounding implementations. Rust paths below are relative to `crates/tervin-app/src/` unless otherwise specified.

## P1

1. **`wait-text` follows a replacement shell that nobody attached.** `ui/src/terminal/sharedscreen.ts:70–81`, `ui/src/components/TerminalPane.tsx:2158`, `ctl/screen_wait.rs:304–315`, `state.rs:2624–2627`

   Attach pane A, start a wait, exit its shell, reconnect in the same pane, and print the marker in the new shell B. The subscription survives on the reused xterm instance and sends B's screen under A's backend ID. The host retains A's exited record and checks only whether its ID exists. The wait can therefore answer yes about B. The menu for B no longer offers to withdraw A's wait.

   I reproduced the incorrect session attribution in the mounted UI.

2. **Undoing a split can lose a live pane while the close question is open.** `ui/src/lib/layoutundo.ts:306–310`, `ui/src/App.tsx:925–933`

   Split A to make B, run a command in B, and invoke Undo. While the question about B is open, have A request an external split C. Confirm the close of B. The callback restores the old tree containing only A. It checks that A remains open, without checking whether C has appeared. C remains in the pane store with its shell alive and no tab containing it. The history update also discards C's split.

   I reproduced this with the mounted app and observed that only B received `ptyClose`.

3. **Redoing a tab close can end an additional running shell without asking about it.** `ui/src/lib/layoutundo.ts:321–325`, `ui/src/App.tsx:1574,1617–1626,1697–1702`

   Close a two-pane tab, undo the close, start a command in one reopened pane, and invoke Redo. While the close question is open, create C through `split-pane` and start work in it. Confirm the original question. The dialog still lists the original command, but `endTab` closes all three shells.

   I reproduced all three close calls. The stale tab confirmation existed before this diff. External splits and layout redo introduce a new route to it.

4. **An external split takes the keyboard from the composer.** `ui/src/lib/ctlsplit.ts:30–41`, `ui/src/components/TerminalPane.tsx:6641–6646`

   Focus the composer with the caller's pane active, then issue `split-pane right` from that pane. Replacing the leaf with a split remounts the terminal component. Its focus effect calls `term.focus()`, so subsequent typing goes into the shell.

   I reproduced `document.activeElement` changing from the composer textarea to `xterm-helper-textarea`. The existing test at `ui/src/app.ctlwindow.dom.test.tsx:197` checks stored focus IDs in a background tab and misses this case.

## P2

5. **The four-pane cap can be exceeded.** `ctl/splits.rs:57–63,77–97`, `ctl/acting.rs:129,225–234`, `commands.rs:521–548`

   There are two independent sequences.

   - Allow four splits, delay their window processing for over 30 seconds, then request another split. The fifth request removes the expired reservations. When the original four eventually spawn, `opened` silently ignores their missing tokens. All five can remain open.
   - With three live splits and a fourth starting, let another request collect its open-pane snapshot before the fourth is registered. Resume that request after the fourth calls `opened`. Its stale snapshot removes the fourth live reservation in `full`, freeing a place for a fifth.

   The mutex protects the reservation map, but the pane snapshot used to prune it is taken outside that mutex.

6. **Closing before spawn finishes can permanently occupy a cap place.** `ui/src/components/TerminalPane.tsx:5005–5012,6596`, `ctl/splits.rs:59–62,107–109`

   Request an external split, then immediately undo or close it while `ptySpawn` is pending. Teardown has no backend ID to close. When spawn resolves, the callback accepts the ID despite the component having been disposed. The host counts the orphan, and even an exited pane remains in its pane map.

   I reproduced the missing close with a delayed spawn response. The spawn cleanup race predates this diff. Its effect on the new cap is new.

7. **An already admitted split can execute after external control is switched off.** `ctl.rs:1481–1485,1752–1756,2001`, `ctl/acting.rs:586–595,225–234`

   Stop an allowed split during its audit write, switch external control off, then let the write finish. The blocking handler can continue through `unfit` and `carry_out`. Neither checks that the original server is still enabled. Shutting down the runtime in the background does not cancel an executing blocking handler.

   This shutdown race predates the new verb.

8. **The checked directory can differ from the directory opened.** `ctl/splits.rs:136,161–166`, `ctl/acting.rs:153–177`, `commands.rs:560–579`, `ui/src/App.tsx:3655–3659`

   Have a rule hold a split for approval, remove the requested directory, then approve. The directory is checked before the question and is never checked again. The spawn path documents that `portable_pty` can silently start the shell in `$HOME`.

   The underlying gap already exists for `open-tab`. Approval makes the interval considerably longer for `split-pane`. `docs/AGENTS.md:1950–1951` promises the checked, audited and opened directories are the same.

9. **Successive waits can interfere with each other's screen subscriptions.** `ui/src/terminal/sharedscreen.ts:50–70`, `ctl/screen_wait.rs:108–114,150–161`

   End wait A while one of its screen submissions is in flight. Start wait B on a new attach to the same pane. Let A's old submission resolve false. Its `stop()` deletes B's entry from `watched`, leaving B's listeners installed. The subsequent stop event for B cannot find them. A further terminal write can send another screen after B ended.

   I reproduced this with delayed IPC responses. The host also identifies submissions and stop events solely by pane ID, so a delayed frame or stop can reach the next wait.

10. **A match can win after withdrawal or expiry.** `ctl/screen_wait.rs:257–267,298–321`, `ctl/screen.rs:89–92`

    Let the pattern match, pause the final rules evaluation, and take the screen back. Withdrawal finds the watch and reports success. The handler then returns `matched: true` without checking withdrawal again. Separately, a matching frame processed after the deadline can win because matching precedes the deadline and pane-presence checks.

    The final decision needs to account for cancellation and expiry through the point where the result is committed.

11. **A brief secure-input interval does not necessarily terminate a wait.** `ctl/screen_wait.rs:293–306`, `state.rs:1830–1845`, `commands.rs:695–703`

    Start a wait on a quiet pane. Report echo off and then echo on within one 250 ms polling interval, without a screen update between them. Print the marker afterwards. The wait sees echo on at both checks and can answer yes. The host already receives the transition but does not end the watch when it occurs.

    This contradicts `SECURITY.md:876–879` and `docs/AGENTS.md:2251–2253`.

12. **The final rules check uses the pane's original directory and host.** `ctl/screen_wait.rs:210–218,260–267`, `ctl.rs:2804–2813`

    Start a permitted wait in directory A. Change to directory B, where an applicable project rule denies `read-screen` or `wait-text`. Once the pane reports B, print the marker. The final evaluation still constructs its context from the captured row for A. It can allow a result that a fresh request in B would refuse.

13. **Redoing a detach can leave a running pane without a mounted terminal.** `ui/src/lib/layoutundo.ts:230–239`, `ui/src/surfaces/terminal/TerminalSurface.tsx:100–105,127–129`

    Detach B from A, undo the detach, then redo it. The recreated tab stays in the background. Undo removed its ID from `everShown`, so its terminal is never mounted again. Close that background tab before selecting it. There is no mounted component to perform the PTY teardown.

    I reproduced the surviving backend with no `ptyClose` call.

14. **Undoing consecutive closes restores the wrong arrangement.** `ui/src/lib/layoutundo.ts:182–200,244–258`, `ui/src/lib/reopen.ts:114–129`

    Start with A and B in one tab and another tab available. Close B, close A, then undo twice within the reopen period. A returns under a new tab ID. The older close record for B still names the original tab and pane IDs, so B comes back in a separate tab. The positional ID mapping then describes the wrong arrangement for subsequent history.

    I reproduced two restored tabs where there had been one.

15. **Repeated tmux target options silently select a target.** `ctl/tmux_words.rs:232–243,246–283,337–345`

    `tervin ctl kill-pane -t A -t B` translates to a request to close A. `take` consumes the first `-t`, and the remaining flags are never checked. The same issue affects `send-keys`, and repeated `-c` or `-T` values are also silently discarded. An ambiguous command should be refused before dispatch.

16. **The Rust verb-inventory test will fail.** `crates/rules-engine/src/classify.rs:9521–9565`, `crates/tervin-app/src/cli.rs:51`

    `cargo test -p rules-engine every_ctl_read_verb_is_one_the_cli_defines` compares the CLI verbs against the union of reads, writes and explicitly classified verbs. The diff adds `wait-text` to that inventory but omits `split-pane`.

    I independently compared the sets from the source. There are 39 CLI verbs and 38 classified names, with `split-pane` the sole difference.

## P3

17. **Some unsupported tmux words and flags are refused without naming them.** `ctl/tmux_words.rs:375–382,547–550`, `ctl.rs:3367–3375,3610–3613`

    `tervin ctl lsp` falls through to general usage. `tervin ctl list-panes -F '#{pane_id}'` says the verb takes nothing after it without naming `-F`. The tmux inventory test explicitly exempts both spellings. `docs/AGENTS.md:2278–2280` promises a named refusal with a reason.

18. **The key reference advertises shadowed tmux bindings.** `ui/src/components/KeyReference.tsx:170–180`, `ui/src/lib/keymap.ts:1641–1655`

    Enable tmux keys and give Ctrl-b itself a personal binding. Dispatch correctly gives the personal binding precedence, but the reference enumerates all compiled tmux rows and presents their unreachable sequences as available.

19. **The control documentation disagrees about which verbs meet Rules.** `docs/AGENTS.md:1934–1938`, `specs/layout-keys-986/plan.md:13–15`

    The overview places `split-pane` under the picker rule and describes reads as free. Both `split-pane` and the attached-screen reads receive Rules decisions. The plan also describes the default decision as matching `open-tab`, although `open-tab` has no Rules evaluation, as correctly stated in `SECURITY.md:884`.

20. **The layout specification still calls the owner's decision outstanding.** `specs/051-pane-layouts/spec.md:5,114,244,306`

    The status says Q7 is unanswered, the recommendation says the split is unbuilt, and Story 11 remains owner-blocked. The same document records the affirmative decision and completed implementation.

## Other checks

- I found no request-field route for choosing another caller's split target. The target comes from the process-lineage result, and extra fields are refused.
- I found no ordinary double consumption of an attach, returned screen text from `wait-text`, condition-variable lost wakeup, or lock-order deadlock. The screen lifecycle races above remain significant. The regex and screen size limits are present.
- The tmux key layer defaults off, personal bindings take precedence, and Ctrl-b twice sends one Ctrl-b. The translated commands pass through the existing verb dispatch.
- All 27 focused UI tests passed, as did lint, type checking and `git diff --check`. The full UI run had 7,479 passes, 123 failures and 33 skips, including sandbox permission failures and a time-zone assertion. Cargo execution was blocked by the read-only sandbox, and the approval request failed. The Rust findings are from source review and the independent inventory comparison.

**P1: 4 · P2: 12 · P3: 4**
