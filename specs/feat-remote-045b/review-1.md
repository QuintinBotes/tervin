# Independent review of `8c2d9e00`, and what was done

Verdict: NO-GO, 2 P1, 9 P2, 6 P3. Every finding was checked against the code first; none was wrong.
Tests are in `crates/tervin-app/tests/task_on_host.rs` unless another file is named. "Seen failing" is a
run of the test with that one fix taken out of the code.

| Finding | What was done | Test | Seen failing |
|---|---|---|---|
| **P1** A NUL in a Task's text ends the heredoc early, and the next line runs on the host | A script with a NUL is refused at the preview and at the press (`unsendable`) | `a_nul_in_the_prompt_never_runs_the_line_after_it_on_the_host` | yes |
| **P1** A connection lost after the agent started released the claim, so a second agent could start | The script is sent in two parts and the second only after `ready`. An unanswered second part keeps the claim, names the session and offers Reconnect | `a_connection_lost_after_the_agent_may_have_started_keeps_the_claim_and_names_the_session`, `a_connection_lost_before_the_part_that_starts_anything_releases_the_claim` | first yes; the second held before too |
| **P2-1** Prompt-off flags in other spellings pass | Values attached to `-a`, `-c` and `-y`, and `approval_policy` inside a profile key, are read. `--settings` and `--allowedTools` are refused | `a_launch_with_a_flag_that_disables_the_hosts_permission_prompts_is_refused` | yes, each of the three |
| **P2-2** A profile's permission mode was dropped | Passed to Claude Code as `--permission-mode`; refused for any other CLI | `a_profiles_permission_mode_reaches_claude_on_a_host_and_is_refused_for_any_other_cli` | yes |
| **P2-3** The CLI's own settings on the host can turn its prompt off, and nothing said so | Not checked, and the preview, Settings, `docs/AGENTS.md` and `SECURITY.md` say so | `the_preview_says_that_the_clis_own_settings_on_the_host_were_not_checked` | not run: words only |
| **P2-4, 7, 9** What one window heard was said of a run another Tervin launched since | A report carries its session, and one of another session is not read by the card, Fetch, Resume or the not-stopped sentence. Fetch and Resume read the run after taking the hold | `what_this_tervin_heard_is_not_said_of_a_run_another_tervin_launched_since` | yes |
| **P2-4, 7, 9** Reconnect read one pane of the window on show | Every pane of the session is listed; any with a process is the run going on | `a_run_is_live_while_any_window_of_its_session_has_a_process` | yes |
| **P2-4, 7, 9** Fetch saved the whole Task row after the network | `Store::set_fetched_worktree` writes the worktree and the time only | `an_edit_made_while_a_branch_is_fetched_is_kept` | yes |
| **P2-5** "live on" had no time on it | "live on `<alias>` when Tervin asked at `<time>` (this machine's clock)" | `a_reattached_run_is_called_live_only_when_the_hosts_supervisor_lists_it` | not run: words only |
| **P2-6** Work done after Fetch, or never committed, was lost without a word | Resume is refused once a run is fetched, on the card and at the press. Fetch names the files no commit holds. The host's worktree is kept unless what landed holds its HEAD | `a_fetch_names_the_files_no_commit_holds_and_ends_the_offer_to_resume`, `a_host_worktree_at_a_commit_the_merge_does_not_hold_is_kept`; `a_fetch_that_left_files_on_the_host_says_which` in `board.dom.test.tsx` | yes |
| **P2-8** A host that gained a key was refused for ever, and a changed key was accepted where the ssh config says so | One recorded key still held is enough; no schema step. `StrictHostKeyChecking=yes` on `ssh` and on git's fetch | `a_host_that_gained_or_retired_a_key_is_still_the_host_of_the_run`, `a_server_whose_key_is_not_the_known_one_is_not_connected_to_whatever_the_ssh_config_says` | yes, `ssh` and git apart |
| **P3** A `%` in the path is decoded by git | Sent as `%25` | `a_repository_path_that_tmux_or_a_git_url_would_expand_means_itself` | yes |
| **P3** tmux expands `#` in `-c` | Doubled | the same test | yes |
| **P3** tmux ends a command at an argument ending in `;` | A backslash goes before it | `an_argument_ending_in_a_semicolon_reaches_the_agent_and_ends_no_tmux_command` | yes |
| **P3** The fetch could reach a submodule's remote | `--no-recurse-submodules` | `a_fetch_from_a_host_reaches_no_submodules_own_remote` | yes |
| **P3** Removal went on when `tmux list-panes` failed | Only tmux's own "no such session" counts as nothing running | `a_host_worktree_is_kept_when_tmux_does_not_say_what_still_runs_in_it` | yes |
| **P3** A Tervin that died during the send left a claim naming no host | The host fields are written before anything is sent (with the second P1) | `a_launch_names_its_host_and_session_on_the_board_before_the_host_starts_anything` | yes |

The reviewer's notes do not number P2-4, P2-7 and P2-9 apart, so the three rows share the label.

The review refuted four suspicions itself, and nothing was changed for them: tags, the environment,
`ForwardAgent`, and an alias pointed at another machine.

## Not covered

- The closures `task_verdict` and the merge queue pass for "what landed holds this commit" are not
  driven against a host: both use the person's own ssh config, which no test reads. The rule is tested
  in `remote::remove_after_merge`, with the same `GitService::contains`.
- A queued merge knows a branch's tip as approved and as its own step rebased it. A tip rebased by an
  earlier step that stopped is known only rebased, so the host's worktree is kept and named.
- Codex's `-s danger-full-access` is not refused. No finding named it: it lifts the sandbox and leaves
  the prompt.

# Second look, at `99333084`

Verdict: GO, by reading only. Two P2s and two of the P3s were fixed afterwards:

| Finding | What was done | Test |
|---|---|---|
| **P2** Codex's `--approve-for-me` was not refused | Refused | `a_launch_with_a_flag_that_disables_the_hosts_permission_prompts_is_refused` |
| **P2** Shell startup text with no newline hid `ready`, and the launch waited for ever | Both scripts begin by ending that line | `a_host_whose_shell_startup_leaves_a_line_open_still_launches_the_agent` |
| **P3** `approval_policy` in an inline table, `--allow-all` and `--allow-tool` passed | Refused | the same test as the first row |

When this branch met #844, a launch on a host turned out to skip that change's check for a session of
the Task still going on in this window. `launch_on_host` asks it, under the same lock:
`a_task_is_not_launched_on_a_host_beside_a_session_of_it_that_went_on`. That lock is why a stalled
connection now ends after a minute (`ServerAliveInterval`), the third P3.

Open, all P3: two fetches at one moment share `FETCH_HEAD`; Claude Code's `auto` mode is accepted on a host; a crash
during the send leaves the Task in Ready with its claim.

# Third look, at the merge with #844 and #853 (`801ce420`)

Verdict: NO-GO on one P2, and three more to fix. The wide `never` match, the keepalive's effect on the
pause setting and the rest of the merge were cleared.

| Finding | What was done | Test |
|---|---|---|
| **P2, blocking** An Approve of work still on its host was refused as "refresh Review", which brings nothing | The host asks whether the work is fetched before it compares what Review showed | `an_approve_of_work_still_on_its_host_says_to_fetch_it_and_changes_nothing` |
| **P2** Review called that Task an incomplete launch | It names the host and Fetch branch | `a_task_whose_work_is_still_on_its_host_says_to_fetch_it` |
| **P2** The verdict lock was held for the whole send, so a host that hangs held up every Stop | Let go once the board names the launch | `a_launch_says_it_holds_the_task_before_anything_reaches_the_host` |
| **P2** Resume on a host never asked whether the Task was sent back since | Refused, on the card and at the press | `a_run_of_a_task_that_was_sent_back_is_not_resumed` |

Open, P3: where the ssh config shares one connection (`ControlMaster`), the options Tervin adds do not
reach a connection that is already open.
