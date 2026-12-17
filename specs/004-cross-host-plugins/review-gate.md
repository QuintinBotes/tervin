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
