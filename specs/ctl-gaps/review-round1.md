# Codex review of the built diff, one round (2026-12-28)

`gpt-6.3-astra`, high effort, read-only, on commit fe9cd5ff: NO-GO. What was done about each comes first, the review as it was
written after it. The fixes were not reviewed again.

| Finding | Done |
|---|---|
| P1 1, a quoted assignment | Fixed: what is quoted is passed over whole where a word or a command ends, and nothing in a `[[ ]]`, a `(( ))` or a `${ }` begins a command (`a_line_is_unread_wherever_a_name_of_the_shells_own_could_run`) |
| P1 2, a newline in an alias | Fixed (same test) |
| P1 3, `exec job`, `${runner:=job}` | Fixed, also for `command`, `builtin`, `emulate`, `trap` and `sched` (same test) |
| P1 4, aliases switched on after the prompt | Fixed: the hook looks at the option again when it empties the line (`a_name_a_widget_changes_as_the_line_is_accepted_gets_nothing_run`) |
| P1 5, a widget that changes an alias at the accept | Fixed: the hook compares the table with the one it said last, and nothing runs where it differs (same test) |
| P1 6, a stale window adds an agent of a name already used | **Not changed.** Older: adding a name again replaces it, and the person asked for that name. Every other profile is kept, since an add changes what is in force and not what the window shows |
| P2 7, an unknown line refused and not asked about | Fixed: it is shown as it was sent, and a deny is asked of what the known aliases make of it too (`an_alias_of_a_function_is_put_to_the_person_and_a_deny_reads_through_it`) |
| P2 8, a word of an expansion in the reason | Fixed: a word is named only where the line itself has it (the tests of 1 and 7) |
| P2 9, a save refused for ever | Fixed: a refusal has the file read again whatever its time and size (`a_refused_save_has_the_file_read_again_though_its_time_and_size_are_the_same`) |
| P2 10, an edit between the comparison and the write | **Not closed**, older; the changelog says so now. The second read, which could take in such an edit unseen, is gone |
| P2 11, Forget with a refused save | **Not changed.** Older, and it errs the safe way: the value the person asked to forget is gone, and its address is kept |
| P2 12, a tab closed while it opens | Fixed (`a_tab_closed_before_its_pane_was_ready_is_not_opened_again`) |
| P3, the claim about held agents | Fixed: SECURITY.md says "that Tervin can tell" |
| P3, what the tests stand in for | The helper says that shells other than zsh are given a report they do not make; `a_line_with_a_function_in_it_is_put_to_the_person_whatever_a_rule_allows` runs a bash without it. The stale window had no test on the host's side and has one now, `a_window_that_had_not_heard_of_a_change_does_not_undo_it` |

---

## P1 — Must fix

1. **A quoted assignment can change the line the rules evaluate.** `crates/shell-integration/src/aliases.rs:489–525`, `crates/tervin-app/src/ctl.rs:3190–3204`. **Pre-existing parser defect, newly applied to pane-local aliases.** With `alias hi=hello`, submit `X='a hi b' /usr/bin/printenv X`. The reader substitutes `hello` inside the quoted assignment and returns `unread: None`. Real zsh prints `a hi b`. An exact deny on the submitted line consequently stops matching.

2. **The new reader misses commands inside multiline aliases.** `crates/shell-integration/src/aliases.rs:260–309,610–616`. **Introduced in the new completeness check.** Define `job() { print FUNCTION; }` and `alias both=$'print first\njob'`, then submit `both`. The reader treats the newline as whitespace and `job` as an argument. It returns `None`, although zsh runs the function. An allow on the expansion can answer without a person.

3. **Function detection misses valid zsh command positions and computed names.** `crates/shell-integration/src/aliases.rs:298–303,536–554`. **Introduced in the new completeness check.** With the same `job` function, submit `exec job` or `${runner:=job}` with `runner` unset. Both run the function in real zsh. The former misses command position after `exec`, and the latter is excluded because it contains `=`. Neither receives the required unknown-function warning from `unread_in`.

4. **Clearing the prompt can report the wrong alias option.** `crates/shell-integration/assets/tervin.zsh:166–179,310–316,327–336`. **Introduced in the new recheck.** Define `alias job='print ALIAS'`, run `unsetopt aliases`, and install `zle-line-init() { setopt aliases }` with `zle -N zle-line-init`. Both the prompt and clearing reports omit `job`, because clearing uses the option cached at `precmd`. I observed all four clearing reports omit it, followed by zsh printing `ALIAS`. The reader considers `job` known.

5. **The final acceptance check verifies text alone.** `crates/shell-integration/assets/tervin.zsh:221–237`, `crates/tervin-app/src/ctl.rs:3248–3253`, `crates/tervin-app/src/ctl/ask.rs:749–753`. **Pre-existing acceptance limitation, left open by this change.** Install a `zle-line-finish` widget that defines `alias hello='print CHANGED'` when `BUFFER` is `hello`. Submit `hello`. All the name reports precede the change, the buffer comparison succeeds, and zsh prints `CHANGED`. This changes the meaning of the submitted line itself. The qualification about hooks running beside the command in `SECURITY.md:887–888` does not describe that outcome.

6. **A stale window can still replace another window's profile.** `crates/tervin-app/src/commands.rs:7223–7229,7382–7396,7534–7541`, `crates/tervin-app/src/secret_address.rs:1142–1165`. **Pre-existing, incompletely fixed.** Open Settings in two windows. Add an ACP agent named `Mine` in the first, then add `Mine` with another binary from the stale second window. The second save removes the first profile by ID and replaces it. The disk comparison succeeds because the host already knows the first edit. Endpoint replacement and secret-route edits also lack the window's original snapshot. Only `agents_save_profiles` checks `was`.

## P2 — Should fix

7. **Some unknown lines are refused instead of being put to the person.** `crates/tervin-app/src/ctl.rs:542–549,2981–2985`, `crates/tervin-app/src/ctl/ask.rs:525–527`. **Introduced interaction with an existing refusal.** Define `job() { print FUNCTION; }` and `alias go=job`. Submit `go`. The reader selects `HumanOnce`, but `put_to_person` refuses the alias because `go` differs from `job`. No approval appears. The same happens in bash when an unrelated launch-shell alias changes the submitted text. `try-command` can nevertheless answer `ask`. This contradicts `SECURITY.md:883–887` and `docs/AGENTS.md:2093–2095`.

8. **An alias's expansion can appear in the preview reason.** `crates/tervin-app/src/ctl.rs:2983–2997`, `crates/shell-integration/src/aliases.rs:290–295`. **Introduced.** With `alias go=private_job` and a function named `private_job`, let the ordinary rules allow `private_job`, then request `try-command` for `go`. The new reason names `private_job`. Removing `expansion`, `sentence` and `risk` leaves that reason intact, contrary to the disclosure promise in `SECURITY.md:830`.

9. **A refused save can remain refused indefinitely.** `crates/tervin-app/src/secret_address.rs:1127–1131`, `crates/tervin-app/src/config_watch.rs:136–146,193–201`. **Introduced interaction with the existing watcher.** Replace `agents.toml` with a different valid file of the same length and modification time, for example through a timestamp-preserving restore. The comparison detects the edit, but the watcher considers that stamp applied already. Refreshing Settings reads the unchanged in-memory profiles. Every retry fails until another filesystem change or restart. A conflict should explicitly initiate a reload.

10. **The file comparison still permits lost edits.** `crates/tervin-app/src/secret_address.rs:1125–1137`, `crates/agent-runtime/src/profile.rs:650–660,703`. **Pre-existing, explicitly acknowledged in code.** If an editor saves a valid change between the comparison and Tervin's rename, the second read checks only that the file parses. Tervin overwrites the edit. The unconditional claim in `CHANGELOG.md:41–42` needs qualification. Also, the new post-save read can adopt a concurrent endpoint edit without applying its adapter, leaving the watcher to see an already-equal configuration.

11. **A refused secret-route save can discard the previously held value.** `crates/tervin-app/src/secret_address.rs:1154–1165`. **Pre-existing ordering, newly reachable on ordinary profile conflicts.** With a value held, edit an unrelated profile on disk and press Forget before the watcher reloads. `forget()` clears the value and grants before `put_in_force` refuses the save. The route remains on disk while the previous in-memory state is lost.

12. **Closing an opening tab can recreate it.** `ui/src/App.tsx:942–944`, `ui/src/lib/store.ts:6930–6942`. **Introduced.** Run `open-tab` with a default program configured and close the empty tab while `agentsOverview()` is pending. When the promise resolves, `addPane` finds the tab missing, creates another and activates it. The pending operation should be discarded when its original tab disappears.

## P3 — Notes

- **The agent-holding claim is broader than the implementation.** `SECURITY.md:1033–1034`, `ui/src/lib/session.ts:685–688,731–734`. **New documentation over an existing limitation.** `startsAgent` explicitly misses agents behind scripts and variables. Commands containing certain quotes or backslashes cannot be offered for a press either.
- **The tests mask part of the production behavior.** `crates/tervin-app/tests/external_control.rs:855–866`, `crates/tervin-app/tests/config_reload.rs:556–564`. **Introduced.** The helper injects a synthetic zsh name report into other shells. The profile test calls `put_in_force` directly, leaving the actual stale-window comparison untested.

## Verified paths

The hidden-flag change looks correct. I checked the current and previous build's daemon launch, hook settings, holder launch and argument dispatch. They consistently put the private flag first and remove the executable name before parsing. The ordinary `open-tab` path now uses `heldIfAgent` correctly.

The rules engine also preserves deny precedence and excludes grants and allows under `HumanOnce`. The principal problems occur when constructing the action and deciding whether its meaning is known.

I reviewed the requested diff read-only, exercised the shell examples against real zsh 5.9 PTYs, and ran `git diff --check`. I did not run the Rust or UI suites or launch the desktop application.

NO-GO
