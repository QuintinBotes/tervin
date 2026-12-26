# Review gate, spec 004 (T003)

One read-only Codex review (`gpt-6.3-astra`, reasoning high) of the built diff at fa74f6b8, as the owner's rule of 2026-12-10 asks. The brief and the verdict are below; resolutions follow.

## Brief

You are doing an independent design and correctness review of one change in this repository (Tervin, a Rust + React terminal workspace). Read-only: do not edit files.

The change is the diff `git diff origin/v3-p4-models...HEAD` in this worktree (spec 004, issue #99, `specs/004-cross-host-plugins/`). Read CLAUDE.md's policy section first, then the diff, then the code it calls.

What it adds:
1. `crates/tervin-app/src/host_plugins.rs` and a new IPC command `host_plugins` (registered in `crates/tervin-app/src/lib.rs`, defined in `commands.rs`): spawns, per host, `claude plugin list --json`, `claude plugin marketplace list --json`, `codex plugin list --json`, `codex plugin marketplace list --json` through `tervin_core::binaries::locate`, each bounded by a 10 s timeout and a 4 MiB output cap, and lists skill directory names under the `installPath` Claude reports. It must write nothing, open no file under an install path, never report "not installed" from an `Unproven` lookup, and never spawn anything other than those list verbs.
2. `crates/tervin-core/src/binaries.rs`: `run_bounded` refactored into `run_bounded_with`, plus `run_bounded_keeping_stderr`, which pipes stderr and keeps its first 16 KiB while draining the rest. Check the existing callers of `run_bounded` keep their behaviour (stderr discarded, same timeout and overflow semantics) and that the new stderr drain cannot hang, deadlock or leak.
3. `ui/src/lib/hostinstall.ts`: composes command lines (`claude plugin marketplace add <url>`, `claude plugin install <p>@<m> --scope user`, `codex plugin marketplace add <url>`, `codex plugin add <p>@<m>`) from plugin names, marketplace names and URLs that come from a host's JSON. These lines are typed into a shell prompt by `ui/src/lib/steprunner.ts` after the person presses Run under the listed lines. The validation regexes are the trust boundary: can any host-controlled value produce shell syntax, an option injection, or a URL other than an https git URL?
4. `ui/src/surfaces/settings/hostplugins.tsx`: the Settings rows and the consent view that hands the sequence to `startStepRun`. Check that nothing is submitted before Run, that the lines submitted are exactly the lines shown, that an Install control is only offered for a host that answered and does not list the plugin, and that absence wording never says "not found" for an unproven or failed host.

Report findings as P1 (wrong behaviour that loses data, weakens security or consent, or breaks an existing caller), P2 (a real defect with a concrete input), P3 (minor). For each P1 or P2 give the concrete input that triggers it and the file and line. Do not report style. End with a one-line verdict: GO or NO-GO.

## Verdict (verbatim)

## P1

1. **An existing marketplace can install a different plugin from the one offered.** `crates/tervin-app/src/host_plugins.rs:222,285`, `ui/src/lib/hostinstall.ts:52`, `ui/src/surfaces/settings/hostplugins.tsx:175–181`

   Claude reports `orbit@team` from `https://github.com/acme/plugins.git`. Codex has a marketplace named `team` pointing to a different repository. The reader discards Codex's marketplace source, and the composer skips marketplace registration based solely on its name. Consent shows only `codex plugin add orbit@team`. The person cannot see which repository supplies the installation. This also violates US4's explicit requirement that every sequence display its Git URL.

2. **Discovery can start a login shell outside the four permitted commands.** `crates/tervin-app/src/host_plugins.rs:156`, `crates/tervin-core/src/binaries.rs:244–245,441–442,649–659`

   With an empty login-PATH cache and `SHELL=/bin/zsh`, calling `host_plugins` starts an interactive login shell, even when both binaries resolve on inherited PATH. That runs startup files with their own possible side effects. The requested `locate` implementation conflicts with the strict spawn restriction. `locate_without_probe` already provides the necessary alternative while preserving `Unproven`.

## P2

3. **The stderr drain can leak a thread and exceed the advertised timeout.** `crates/tervin-core/src/binaries.rs:825–828,867–876,893–906`

   A CLI exits after starting a long-lived background helper that inherits stderr. The detached reader remains blocked until that helper closes the pipe. Returning from `recv_timeout` does not stop it. If both pipes remain open, their sequential waits add another 20 seconds to the original 10-second budget. Timeout and overflow paths also abandon the reader. Both drains need cancellable reads and a shared deadline for this caller.

4. **The URL validation accepts sources that have no established Git provenance.** `crates/tervin-app/src/host_plugins.rs:335–338`, `ui/src/lib/hostinstall.ts:29,44`

   A Codex entry with `sourceType: "local"` and `source: "https://example.org/catalog.json"` produces an install sequence. The reader ignores `sourceType`, and the regex accepts arbitrary HTTPS paths and invalid ports such as `70000`. I confirmed both forms using the actual composer.

5. **Stale consent remains runnable after the target becomes ineligible.** `ui/src/surfaces/settings/hostplugins.tsx:76–84,104–110,172,186`

   Finish an installation, reopen Install while the refresh is pending, then let the refresh report that the target already lists the plugin or timed out. The Install button disappears, but the old Run button remains enabled. I reproduced both cases with the actual React component and a stubbed runner. Disable offers during refresh and invalidate consent when its underlying offer disappears.

6. **A failed marketplace lookup is treated as an empty marketplace list.** `crates/tervin-app/src/host_plugins.rs:190–196`, `ui/src/lib/hostinstall.ts:52`

   Codex successfully returns `{"installed":[]}`, but its marketplace command exits nonzero. The UI offers marketplace registration despite having no evidence that registration is needed. Preserve the marketplace lookup failure separately and withhold the sequence until configuration is established.

## Checks passed

- Existing `run_bounded` callers retain discarded stderr and their previous timeout and overflow behavior.
- `Unproven`, failed, timed-out and empty plugin answers remain distinct.
- The production reader uses fixed list arguments and reads directory names without opening skill file contents.
- The consent view passes its displayed step array directly to `startStepRun`. The runner applies Rules before submission.

The review was read-only. I exercised the composer and refresh race in memory. I did not run the full Rust or Vitest suites or invoke the live host CLIs. The worktree remains clean.

**NO-GO**
## Resolutions

1. P1, a marketplace skipped by name. Fixed: every sequence adds the marketplace from the URL, so the URL is always a listed line; the hosts' marketplace names are no longer read or sent. Test `the_marketplace_is_added_even_when_the_host_has_one_of_that_name`.
2. P1, `locate` may start a login shell. Fixed: `host_plugins::read` uses `binaries::locate_without_probe`; before the probe has answered, a host off Tervin's own PATH is `Unproven`. No new test (the path is the existing lookup's own, tested in `binaries`).
3. P2, the stderr wait adds a second bound. Fixed: standard error is waited for within standard output's bound. Test `a_helper_holding_both_pipes_costs_one_wait_and_not_two` (failed at 2.05 s before). The reader thread left behind while a helper holds the pipe is the same shape as the existing standard-output drain; not changed.
4. P2, an https address without git provenance. Fixed: a Codex cell names a URL only when `marketplaceSource.sourceType` is `"git"`, and the composer refuses a port. Tests `a_codex_source_that_codex_does_not_call_git_names_no_url`, and a port case in `a_name_or_source_that_is_not_plain_is_never_composed_into_a_line`. Note: `"git"` has not been seen in a Codex list on this machine, so Codex offers no "Install on Claude" here yet.
5. P2, stale consent after a refresh. Fixed: Install and Run are disabled while the hosts are read again, and the listed lines are drawn from the current answer's offer, so an offer that disappears takes its Run with it. Test `no_install_is_offered_while_the_hosts_are_read_again`.
6. P2, a failed marketplace lookup read as empty. Gone with 1: Codex's marketplace list is no longer spawned, and a failed Claude marketplace list only means no cell offers a URL.

# Second part, 2026-12-26: Muse, and Codex's list

One read-only Codex review (`gpt-6.3-astra`, reasoning high) of the built diff, before it was committed.
No second review was asked for.

## Brief

You are doing an independent design and correctness review of one change in this repository (Tervin, a Rust + React terminal workspace). Read-only: do not edit files. Do not run `claude`, `codex` or `muse`.

The change is the staged diff, `git diff --cached`, in this worktree (spec 004, issue #99, `specs/004-cross-host-plugins/`). Read CLAUDE.md's policy section first, then the diff, then the code it calls. An earlier review of the part that was already there is in `specs/004-cross-host-plugins/review-gate.md`.

What it adds:
1. `crates/tervin-app/src/host_plugins.rs`: a third host, Muse. New spawns: `muse plugins list --json`, `muse plugins marketplace list --json`, `muse plugins inspect <id> --json` (only for a plugin that declares a hook or MCP server), and `muse skills list --source project --workspace <project> --json` (only from the Settings command). Codex is now asked with `--disable remote_plugin`, because its plain list did not answer in two minutes. All bounded by the existing 10 s limit. It must write nothing, never report "not installed" from an unproven lookup, never trust a workspace, and never start Muse with its update check on.
2. The IPC answer of `host_plugins` in `commands.rs` gains `family` and `review` per cell, `muse_marketplaces` and `muse_skills`; `ui/src/lib/api.ts` mirrors it. Check the two shapes agree, and that the other callers of `host_plugins::read()` (`stack.rs`, `review_voice.rs`, `lane_findings.rs`, `work.rs`) keep their behaviour with a third host in the rows.
3. `ui/src/lib/hostinstall.ts`: a Muse install sequence (`muse plugins marketplace add <name> <url>`, `muse plugins install <plugin>@<name>`; the add is left out only where Muse already has that name from the same URL, and there is no sequence where the name came from elsewhere) and an activation sequence (`muse plugins approve <stable id>`, one line per held hook or MCP server). These lines are typed into a shell by `steprunner.ts` after the person presses Run under the listed lines. Every part comes from a host's JSON: can any value produce shell syntax, an option, or an approval of something the person was not shown?
4. `ui/src/surfaces/settings/hostplugins.tsx`: the rows, what Muse holds with what it runs, and the consent view. Check that the lines sent are the lines shown and that the git URL is always on screen for an install.
5. `crates/agent-runtime/src/instructions.rs` and its copy in `ui/src/components/ProjectInstructions.tsx`: which instruction files Muse reads. A wrong "native" is the most damaging answer.
6. `crates/agent-runtime/tests/instructions_live.rs`: a Muse test on its echo provider with the network denied, and a Claude test that runs only with `TERVIN_LIVE_CLAUDE=1`.

Report findings as P1 (wrong behaviour that loses data, weakens security or consent, or breaks an existing caller), P2 (a real defect with a concrete input), P3 (minor). For each P1 or P2 give the concrete input that triggers it, the file and line, and whether this change introduced it. Do not report style. End with a one-line verdict: GO or NO-GO.

## Verdict (verbatim)

#### P1

1. **Muse can approve a different command from the one displayed.** Introduced by this change.  
   `crates/tervin-app/src/host_plugins.rs:526–545,583–595`, `ui/src/lib/hostinstall.ts:76–80`

   Suppose `plugins list` reports `plugin:probe-two:mcp_server:srv` running `node old.mjs`. The plugin updates before `inspect`, which reports the same stable ID running `node new.mjs` with `review_needed`. Tervin retains the old command and offers approval of the new one. The captured inspect response contains both `definition_hash` and `source_digest`, which the reader discards.

   Derive the displayed command and approval status from the same inspection, and invalidate consent when the reviewed definition changes.

2. **The pane can install from a different marketplace than the URL shown.** Introduced by this change.  
   `crates/tervin-app/src/host_plugins.rs:333–340`, `ui/src/lib/hostinstall.ts:56–61`, `ui/src/surfaces/settings/hostplugins.tsx:104,126–135`

   Tervin's Muse configuration has `team` pointing to repository A. The focused shell has a different `XDG_DATA_HOME`, where `team` points to repository B. Settings displays A and omits the marketplace add. Run sends `muse plugins install orbit@team` to the shell, which resolves B. The same configuration mismatch affects capability approvals.

   The discovery and execution contexts need to agree before relying on an existing marketplace or approval target.

3. **The approval display loses command semantics.** Introduced by this change.  
   `crates/tervin-app/src/host_plugins.rs:528–544,569–575`, `ui/src/surfaces/settings/hostplugins.tsx:198–203`

   A hook with `shell_command` equal to `echo one\necho two` runs two commands. The ordinary HTML span collapses the newline and displays `echo one echo two`. Likewise, MCP argument arrays `["node","a b"]` and `["node","a","b"]` produce identical descriptions. The person cannot distinguish what they are authorizing.

   Preserve shell whitespace and render argument boundaries unambiguously.

4. **Muse's update suppression does not cover every invocation.** Introduced by this change.  
   `ui/src/lib/hostinstall.ts:59–60,80`, `crates/tervin-app/src/host_plugins.rs:333–340`

   With `MUSE_NO_AUTO_UPDATE` unset in the focused shell and the launcher's update interval expired, each new install or approval line can initiate an update check. The Rust discovery environment does not propagate to that shell.

   There is a second concrete case in discovery. With `MUSE_LAUNCHER_INSTALL=1` inherited by Tervin, the installed launcher enters its installer branch before checking `MUSE_NO_AUTO_UPDATE`. I confirmed this by reading `~/.local/bin/muse:1102–1125` without executing it.

#### P2

5. **Untrusted Muse workspaces are reported as having instructions in force.** Introduced by this change.  
   `crates/agent-runtime/src/instructions.rs:270–274,362–376`, `ui/src/components/ProjectInstructions.tsx:281–285,351–357,409–420`

   Open an untrusted project containing only root `CLAUDE.md` and select Muse. The badge says **in force**. Rust's `in_force()` also returns true. The trust qualification is confined to the tooltip for this file. The new live test itself establishes that trust changes whether project instructions load.

   Keep the precedence rule, but distinguish conditional readership from observed workspace trust.

6. **A failed Muse marketplace lookup becomes an empty list.** Introduced by this change, recurring from finding 6 of the earlier review.  
   `crates/tervin-app/src/host_plugins.rs:290–296,470–489`, `ui/src/lib/hostinstall.ts:56–60`

   Muse returns `{"plugins":[]}` while its marketplace list times out. Claude reports `orbit@team` from A, and Muse already has `team` from B. Settings offers an add and install sequence despite the conflict. Muse's documented nonzero add result should halt this sequence, but the offer itself violates the requirement.

   Preserve an unavailable marketplace answer separately and withhold the install until it is known.

7. **Project skills survive a project switch.** Introduced by this change.  
   `ui/src/surfaces/settings/hostplugins.tsx:106–119,168–178`, `ui/src/surfaces/settings/SettingsSurface.tsx:606–608`

   Open Settings on project A, whose skill is `a-only`, then switch to project B while Settings remains mounted. The component never requests B's skills and continues describing `a-only` as belonging to “this project.” I reproduced this in memory. An outstanding request for A can also populate the view after the switch.

8. **The committed readership fixture guarantees a Rust test failure.** Introduced by this change.  
   `crates/agent-runtime/src/instructions.rs:1703,1769–1774`, `ui/src/lib/readership-matrix.json`

   Run `the_readership_table_matches_the_committed_fixture` without the regeneration variable. The generated matrix now contains `muse`, and the staged fixture does not. I checked the index directly. The TypeScript matrix test iterates the existing fixture keys, so it misses the missing row.

9. **Inspection creates unbounded concurrent processes and threads.** Introduced by this change.  
   `crates/tervin-app/src/host_plugins.rs:583–597`, `crates/tervin-core/src/binaries.rs:970,1003`, `Cargo.toml:68`

   A valid JSON list containing 10,000 distinct plugins with one hook each fits within the 4 MiB limit. I measured a representative document at 1,388,903 bytes. The reader attempts one scoped thread per plugin, with additional process and pipe-reader threads. Resource exhaustion can panic the reader, and release builds use `panic = "abort"`.

   Bound inspection concurrency and avoid doing approval discovery for callers that only need Claude's installs.

10. **Malformed skill answers are reported as genuine absence.** Introduced by this change.  
    `crates/tervin-app/src/host_plugins.rs:614–628`, `ui/src/surfaces/settings/hostplugins.tsx:171–175`

    A successful `skills list` response of `{}` or `{"skills":null}` produces “Muse lists no skills in this project.” Neither establishes an empty list. Validate the response shape before making that claim.

11. **The advertised timeout can be exceeded.** Partly introduced by this change.  
    `crates/tervin-app/src/host_plugins.rs:274–287,316–318`, `crates/tervin-core/src/binaries.rs:868–885`

    A plugin list answering after nine seconds followed by a hanging inspection costs approximately nineteen seconds, including for Stack and Review Voice. The second inspection phase is new. Separately, the existing bounded runner gives inherited output pipes another full timeout after process exit. A host exiting after nine seconds with a helper holding stdout open can therefore consume nineteen seconds on one invocation.

#### P3

- `crates/tervin-app/src/host_plugins.rs:587` passes the JSON plugin ID directly as an inspection argument. An ID such as `--help` is interpreted as an option. Reject option-shaped IDs before spawning.
- `ui/src/lib/strings.ts:2484–2485` reports failures of `muse plugin list`, although the actual command uses `plugins`.
- `crates/agent-runtime/tests/instructions_live.rs:64–69` replaces PATH with `/usr/bin:/bin`. A forwarding Muse wrapper that finds its real executable further down PATH, as documented in spec 003's research, will fail this test.

#### Checks passed

- Rust's serialized IPC fields and TypeScript's declarations agree, including nullable fields and skipped internal paths.
- `Unproven` remains distinct from `NotInstalled`. Production discovery uses `locate_without_probe`, and the skills request supplies no workspace-trust flag.
- Stack and Review Voice exclude Muse through its absent install path. Ponytail explicitly filters for Claude. Work uses Stack's selection logic.
- The shell composer rejects the tested malformed names, option-shaped selectors and malformed approval IDs.
- The displayed install and approval lines matched the requests handed to the runner in my in-memory checks. Nothing was submitted before Run. The same-URL install displayed its Git URL.
- The Claude live test checks `TERVIN_LIVE_CLAUDE=1` before lookup. The Muse echo test uses the network-denying seatbelt profile and a temporary home.

**Verification:** TypeScript typechecking and `git diff --cached --check` passed. I exercised the actual TypeScript composer and React components in memory with stubbed host and runner dependencies. I did not run the Rust or Vitest suites, execute any of the three host CLIs, or edit files.

**NO-GO**

## Resolutions

1. P1, the approval of another definition than the one shown. Fixed: the id, the command and the definition's hash come from one `inspect` answer, and each approve line follows a line that finds that hash in the pane's Muse and stops the run where it is gone. Tests `what_is_approved_and_what_it_runs_come_from_one_answer`, `an_approve_line_comes_after_one_that_finds_the_definition_that_was_listed`. What is left is a change between those two lines.
2. P1, a pane whose Muse has another configuration. Fixed: where Muse has the marketplace, the first line looks for its name and URL in the pane's own Muse, and the install is not sent if it finds nothing; 1's line does the same for an approval. Tests `the_muse_sequence_names_the_marketplace_and_looks_for_it_where_muse_has_it` (the line is run by `sh`), `the_git_url_is_on_screen_even_where_muse_has_the_marketplace_and_the_add_is_left_out`.
3. P1, the display lost line breaks and argument boundaries. Fixed: line breaks are drawn, and a list of arguments is shown as JSON. Tests `only_what_muse_says_is_waiting_for_review_is_offered_for_it_with_what_it_runs`, `a_muse_cell_names_its_family_and_what_muse_holds_with_what_it_runs`.
4. P1, Muse's update check. Not changed. In a pane it is the person's own `muse` at their own prompt, as if they had typed it. `MUSE_LAUNCHER_INSTALL=1` in Tervin's environment is the variable Muse's installer sets for itself; no way for Tervin to inherit it was named, and the Muse runtime has the same gap already.
5. P2, an untrusted workspace read as in force. Fixed: a fifth answer, `after_trust`, which is not in force and which the badge says as "after trust". Tests `muse_reads_agents_md_and_claude_md_only_where_no_agents_md_sits_beside_it`, `is what Muse reads, and a root CLAUDE.md only without it`. SC-004 says `Native` for Muse; this is the narrower claim.
6. P2, a failed marketplace list read as empty. Fixed: it is `None`, no install on Muse is offered, and the page says so. Tests `a_muse_plugin_whose_review_state_was_not_read_offers_nothing_to_approve`, `muse_is_offered_no_install_where_the_name_is_from_elsewhere_or_its_list_is_unknown`.
7. P2, skills of the project before. Fixed: the hosts are read again when the project changes and a late answer is dropped. Test `the_skills_of_the_project_before_this_one_are_never_drawn_as_this_ones`.
8. P2, the readership fixture. It was being regenerated while the review ran; committed with the change.
9. P2, unbounded `inspect` processes. Fixed: four at a time within the one bound, and only for Settings.
10. P2, a skills answer without a list. Fixed. Test `a_skills_answer_without_a_list_is_not_read_as_no_skills`.
11. P2, the bound. The new half is fixed: `inspect` gets what is left of the host's ten seconds. Test `a_slow_list_and_a_hanging_inspect_cost_one_bound_and_not_two`. The other half, a helper that holds a pipe after the host exits, was there before and is not changed.

P3: an id that reads as an option is no longer asked about; the failure sentences name `muse plugins list`; the live test keeps the caller's PATH.
