# Verifying Tervin yourself

> **In development.** Tervin v0.1.0 is the first release. This document is how to check it
> for yourself, and it is honest about what the automated suite does and does not prove. See
> the [status notice](../README.md#status) in the README.

Every command below was run on a clean checkout before being written down. None of it is
copied from memory.

**The thing worth understanding first:** a green suite is not the same as the product being
correct. Tervin is a GUI driving real PTYs. The suite deliberately avoids mocking the thing
under test, which is why it catches a great deal, but a test cannot tell you whether the
terminal *feels* right, whether an agent Thread reads clearly, or whether a theme is
legible. §3 is the part only you can do.

How many tests that is, this page no longer says. The count lives in
[`test-counts.json`](test-counts.json), written by `scripts/test-counts.mjs` from a real run
and checked by CI on every push. It was written down by hand in three documents once, and
the three disagreed.

---

## 1. Setup

```sh
git clone git@github.com:QuintinBotes/tervin.git
cd tervin
pnpm install --frozen-lockfile
```

What you need, with the versions this was verified against:

| Tool | Verified with | Why |
| --- | --- | --- |
| Node | 22.21.1 | The UI build and test runner. 20+ should work. |
| pnpm | 10.32.1 | Pinned in `packageManager`; `npm` will not reproduce the lockfile. |
| Rust | 1.97.1 | The workspace. Stable, nothing nightly. |
| Xcode CLI tools | any recent | Tauri links against system frameworks. |

`--frozen-lockfile` matters. Without it a resolver difference can hide a real breakage.

---

## 2. The automated suite

Run all of it. Roughly two minutes cold, well under one warm.

```sh
cargo test --workspace --no-fail-fast
pnpm exec vitest run
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy -p tervin-app --features e2e --all-targets -- -D warnings
cargo fmt --all -- --check
pnpm typecheck
```

Two of those lines look redundant and are not. `--workspace` resolves default features, so
the `#[cfg(feature = "e2e")]` arm that registers the embedded WebDriver is not compiled by
the line above it — only by the one naming the feature. And `pnpm typecheck` runs tsc twice,
once for the root config and once for `tests/e2e`, because a bare `tsc --noEmit` reads the
root config alone and would leave the E2E harness compiled by nothing.

**Neither of the first two lines prints a number this page will vouch for.** The counts are
in [`test-counts.json`](test-counts.json), one entry per half, each carrying the command,
the machine and the date it was seen on. The halves are recorded separately because
`.github/workflows/ci.yml` runs the Rust suite on macOS and the UI suite on Linux: no job
has ever observed both, so a combined total would be a figure nothing ever measured in one
sitting. That was the state this page was in before the file existed — two numbers taken
weeks apart, printed as though they were one reading.

They are a floor rather than a total. `scripts/test-counts.mjs --check` passes a run that
is *above* the floor and tells you how to raise it, because a check that reddens every
branch which adds a test is a check people learn to route around. A run *below* it fails,
which is the whole reason for publishing anything at all — see the paragraphs after the
history.

The older figures are kept, because a total that only ever moves up is the point of the
paragraph after them — verified on a clean checkout at v0.1.0:

```
rust: 680 passed, 0 failed
Test Files  9 passed (9)
     Tests  319 passed (319)
```

Measured again later, on the tree that had gained the capability-surface, production-panic,
pane-agent-detection, design-token, CI-coverage, e2e-launcher, mounted-application and
scenario-ledger files since:

```
rust: 756 passed, 0 failed, 0 ignored
Test Files  25 passed (25)
     Tests  445 passed (445)
```

Both figures were measured on the tree that added the ACP permission-route tests, the
arbiter's audit-actor test, the restart-failure tests and the terminal-link resolution
tests. Measured with `--no-fail-fast`, which is the only way the Rust number means what
it says — see below.

Measured again on the tree that finished the Blocks-over-SSH work, which added tests to
`block-engine`, `shell-integration`, `session-manager` and `tervin-app`. Both halves this
time, on one tree, in one sitting:

```
rust: 976 passed, 0 failed, 0 ignored   (39 test binaries)
Test Files  56 passed (56)
     Tests  933 passed (933)
```

Measured again after the terminal-profile and appearance work, which added tests to
`session-manager`, `tervin-app` and the whole of `ui/src/design`. The UI half only, in a
sitting that did not run the workspace:

```
Test Files  76 passed (76)
     Tests  1132 passed (1132)
```

Every Rust figure above is what `--no-fail-fast` reported summed across every binary, on
macOS. It is one machine's number, and the one thing that legitimately moves it is the
platform: `crates/tervin-app` carries tests behind `#[cfg(target_os = "macos")]`, which do
not compile elsewhere, so the same tree counts lower on Linux. That is why every entry in
`test-counts.json` records the machine it was seen on.

**A missing shell is not one of those things**, and this page used to say it was. The tests
needing `bash`, `fish`, `nu`, `pwsh` or `zsh` print `skipping: … is not installed` and
return from *inside* the test body, so libtest counts them as passed and the total does not
move. Observed rather than reasoned: the machine this was written on has no `pwsh`, and
`powershell_reports_the_command_its_exit_status_and_the_prompt_boundaries` still reports
`test result: ok. 1 passed`. What such a machine loses is the evidence and not the count —
those tests prove nothing there, which is why `test-counts.json` records which shells were
present beside the number. On one platform, there is no smaller total that is benign.

If a run comes in *lower* than the floor, something is wrong: a suite has been skipped or a
file failed to load. A silently smaller total is the failure mode that caught me out during
development, when a merge dropped a whole `describe` block and every remaining test still
passed.

`--no-fail-fast` is on that line for the same reason, and it is not optional if the suite is
being used as a gate. Without it `cargo test` stops at the first binary that fails and never
runs the rest: a single failure in `blocks_end_to_end` left four binaries unexecuted and
reported 729 tests where the true total was 746. The count reads as a smaller suite rather
than as an interrupted one, which is the identical trap arriving through the runner instead
of through a dropped file.

### The sitting the floors were recorded from, and the three things it did not do

`test-counts.json` says how many tests ran. It cannot say which lanes were run beside them,
or what was skipped, and a reader deciding whether a commit was verified wants both. So the
sitting is written down here: **2026-08-21, on Darwin 25.6.0 arm64, with Rust 1.97.1, Node
22.18.0 and pnpm 10.32.1** — the security review of spec 34, which is the last work to have
touched this tree.

All six commands in the block at the top of §2 were run, and every one of them was green:
no failing test in either suite, no warning from either clippy line, nothing from
`rustfmt`, and both `tsc` invocations silent. The Rust half ran under
`--no-fail-fast` and reached every binary, so its total is a whole suite rather than an
interrupted one. The two counts were then taken from those runs with the recording form in
`test-counts.json`'s `how.record` — `--reporter=json` for the UI half, a `tee`d log for the
Rust one — and both came in above the floor they were checked against before it was raised
to meet them. That is the only direction `--record` should ever be used in.

**Three things that sitting did not do. None of them is covered by the green above, and
each is a real absence rather than a formality.**

- **`the_real_cli_honours_a_refusal` did not run.** It is the only test that proves Claude
  Code's `PreToolUse` hook *honours* a refusal rather than politely ignoring it, and it is
  skipped unless `TERVIN_LIVE_CLAUDE=1` is set. This sitting did not set it: there was no
  `ANTHROPIC_API_KEY` in the environment, and the alternative — the OAuth session the
  machine's own `claude` is signed into — would have spent the account's tokens on a call
  nobody asked for. So the test returned early from inside its own body and, exactly as the
  paragraph about absent shells above describes, was counted as passed while proving
  nothing. **The Claude Code hook route is unverified at this commit.**
  `tests/e2e/permission-gate.e2e.ts` makes the same claim over ACP, which is a different
  mechanism and not a substitute for it.
- **No Apple event was delivered to anything.** `install_scripting` needs
  `NSAppleScriptEnabled` in an application bundle's `Info.plist`; no test binary has a
  bundle, so it logs `NotAttempted`, registers no handlers, and every `osascript`-shaped
  claim in this repository is about code reached by a direct call. The decisions behind both
  verbs *are* driven — `tests/scripting_dictionary.rs` calls them with external control off
  and on — but whether an Apple event reaches this process at all was not observed here and
  is `MANUAL-TEST.md` §9n.
- **The desktop lane did not run.** `pnpm e2e` builds a real app and drives a real
  WKWebView, and nothing in the list above touches it; what it can and cannot claim is under
  *Desktop end-to-end tests* below. A green Rust and UI run says nothing about it either
  way.

### What these tests actually exercise

This is not a mocked suite, which is why it is worth running:

- **Real PTYs driving real programs.** The terminal tests spawn actual `vim` and `less` and
  assert on what comes back, so a change that breaks a full-screen program fails here rather
  than in your hands.
- **A real daemon, over a real Unix socket, and then as a real process.** The claims about
  a pane — a marker split across reads, an OSC 52 query, a large burst, a resize reaching
  the child, `vim` entering and leaving the alternate screen — are written once in
  `terminal-core/tests/harness/` and run twice: `pty_roundtrip.rs` runs them with the pty in
  this process, `daemon_client.rs` runs the same assertions through a real `UnixListener`, a
  real `Supervisor` and a real `DaemonClient`. That is what makes "the pane behaves
  identically through the socket" a comparison rather than a claim, and it is why dropping
  the alternate-screen flag from the decoder turns the socket half red while the in-process
  half stays green. Above it, `tervin-app/tests/daemon_lifecycle.rs` and
  `daemon_failure_modes.rs` spawn the shipped binary as a real detached daemon: an idle one
  exiting on its own with its own log line naming the timeout it ran to, a `tervin daemon
  stop` that prints the pane count before it signals and process ids that are actually gone
  afterwards, a daemon killed with `SIGKILL` while two panes are live, and version skew
  refused by name with the old daemon left running. After the kill, what is asserted is what
  the window *recorded* about each pane — the same reason, no exit status, no "exited" in the
  wording — rather than that an event fired. **No Rust test here sees a screen**; the two
  e2e files below are where a restored pane's own line is read.

  One test in `daemon_server.rs` is there to hold a decision rather than a feature.
  `two_clients_attached_at_once_are_fed_the_same_pane_and_the_daemon_prefers_neither` is the
  only place two connections are subscribed to one live pane *at the same moment* — every
  other multi-client test drops the first and waits for the daemon to notice — and it asserts
  the symmetry that makes stage 3 of `COMPETITIVE-SPEC.md` §3.8 more than plumbing: neither
  connection is the pane's owner, so nothing there decides which window would record the
  Block. Anything that makes one of them a reader turns it red, which is the point.
- **A real tmux, on a socket nothing else can reach.** `session-manager/tests/tmux_control.rs`
  speaks the control-mode protocol to the machine's own tmux over a private socket in a
  temporary directory (`-S`), with `-f /dev/null` so nobody's `~/.tmux.conf` decides what a
  test observes and `kill-server` on drop so no server outlives its test. The user's own
  tmux server is never touched, which is the part worth stating rather than assuming: a
  control-mode test that attached to the ambient server would be typing into the windows
  somebody is working in. What the real binary buys is everything a parser cannot check
  against itself — `%output`'s octal escapes decoded back into the bytes a real command
  wrote, `send-keys -H` input demonstrably arriving at a real shell, a detach announced and
  a reattach finding the same windows, a window killed behind the client's back arriving as
  a notification, and
  `attaching_to_a_session_that_does_not_exist_fails_with_tmuxs_own_sentence`, which is the
  honesty rule at protocol level: the refusal a user reads is tmux's, not one Tervin
  composed on its behalf. The shell inside is `sh` rather than the user's own, because the
  assertions are about bytes and a configured zsh prompt writes escapes no assertion should
  have to dodge. A machine without tmux returns early, so what is lost there is the evidence
  and not the count. Above it, `tervin-app/tests/tmux_control_mode.rs` is the mapping onto
  the workspace — a window becoming a tab, a pane becoming a split, each pane minted a
  Tervin id and written through the ordinary `pty_write` door — and `COMPETITIVE-SPEC.md`
  §3.4 states what stage one deliberately does not do.
- **A real zellij, standing up a session per test.**
  `session-manager/tests/zellij.rs` runs every verb the command palette offers — new tab,
  new pane, rename tab, go to tab — against a real zellij 0.44.3, and checks each one by
  asking the session itself rather than by reading the command back: `query-tab-names` for
  the names, `dump-layout` for the shape and for which tab has focus. The layout importer
  is proved in the same binary and against the same sessions, which is the only check of
  that mapping that does not come down to trusting whoever wrote it.
  `the_tree_read_from_a_docs_layout_is_the_tree_zellij_draws_from_the_same_file` starts a
  session *from* zellij's own documented layout and asserts the tree Tervin reads out of
  the file equals the tree Tervin reads out of what zellij drew from it, and
  `a_session_this_test_built_imports_as_the_tabs_and_splits_it_built` goes the other way,
  building a session with the verbs and importing its dump.

  **The isolation is `TMPDIR` and `HOME`, and it is written down here because the obvious
  answer does not work.** On 0.44.3 a session's socket path is derived from `TMPDIR` and
  its resurrection metadata from `HOME`, and `ZELLIJ_SOCK_DIR` and `ZELLIJ_CACHE_DIR` were
  observed being ignored — so every zellij process a test starts is given one temporary
  directory as both, plus `--data-dir` inside it and either `--config /dev/null` or a
  config the test wrote there. That directory has to be created directly under `/tmp` with
  a three-byte prefix: the socket lives at `$TMPDIR/zellij-<uid>/contract_version_1/<name>`
  and has to fit `sun_path`'s 104 bytes, and from the ambient per-user temp directory
  0.44.3 refused every session name with `session name must be less than 0 characters` —
  the budget arithmetic gone negative. `ZELLIJ` is removed from the environment too, so
  the binary behaves the same run from inside somebody's own zellij. Sessions are capped at
  three at once, because seven servers, clients and shells racing each other starved a
  session that comes up in three seconds past a thirty-second deadline.

  **A machine without zellij proves none of this and says so.** Each of the seven live
  tests returns early when the binary does not resolve, so the suite stays green for a
  contributor who never installed it — and what is lost there is the evidence, not the
  count, the same asymmetry the missing-shell paragraph above describes. Measured: with a
  `PATH` and a login shell that cannot find zellij the binary reports `13 passed` in 0.03s,
  against 3.2s when it is there. The six layout tests still mean something on such a
  machine, because they read files.

  **What none of it covers is a window.** No Rust test here sees the palette rows, the
  approval sheet or an attached pane, and `palette.zellij.dom.test.tsx` sees those without
  a zellij: a denial, a request answered Deny, an edited command a verb cannot honour, a
  word from the host this build has no case for, and an approval that arrives from the
  macOS banner rather than through the sheet. The join between the two is `MANUAL-TEST.md`
  §1m.

  **What the gate is worth is asserted rather than described.**
  `commands::tests::zellij_gate` runs the real engine with the shipped `default_rules()`
  over `session_manager::zellij::command_line`'s own output, and holds two facts that had
  been written down wrongly: an allowed row leaves *no* audit row, because
  `evaluate_action` records a trigger's action and not a person's; and the approval sheet
  *is* reachable by hand, because the shipped rules are unanchored patterns read against
  the whole line and a tab name is part of that line. Renaming a tab to `git push --force`
  is held under "Force push", with a low risk chip over a sentence about remotes.
- **Real `nu` and real `pwsh`** for the shell hooks that ship for them
  (`shell-integration/tests/real_shells.rs`). Reading a hook back only proves what is
  written in it, which for nushell was actively misleading: nushell emits OSC 133 itself,
  so a hook containing those marks would have been sending a second copy of every prompt
  boundary. The tests type a command into the real binary and read the signals off the
  escape tap. A machine without one of the shells skips that test rather than failing.
- **A real second shell started at a real prompt**, in the same file, because whether a
  subshell keeps the hook is decided by the injection mechanism and not by the hook: an
  environment variable is inherited and an argument to the launch command is not. What
  that measurement found is recorded in `Shell::hook_reaches_a_nested_shell`, including
  the one answer nobody expected — a nested nushell inherits `tervin.nu`'s own "already
  loaded" guard along with the directory, because in nushell `$env` *is* the environment.
- **A real filesystem and a real prompt for the remote install**
  (`shell-integration/tests/remote_install.rs`). The script a remote host would run is
  rendered by the same function that produces the text shown for consent, run against a
  scratch `HOME`, and the result compared file by file: Tervin's own hook, one fenced region
  in the startup file, a copy of that file taken before it was appended to, and nothing else
  changed. The one-line form is then typed at a real zsh, fish and nushell prompt, because
  "it works when piped" and "it works when typed" are different claims — fish 4.8.1 rejects a
  here-document and leaves the whole script sitting on its command line, which is how the
  first version of that line was found to be wrong. **This file opens no SSH connection**:
  everything on the far side of it is a local scratch directory. The two that do are the
  next entry, and what stays unticked in `MANUAL-TEST.md` §2 is the part neither of them
  reaches — a host that is not this machine.
- **A real `sshd`, stood up for one test and torn down with it.**
  `session-manager/src/sshd_fixture.rs` runs OpenSSH's own daemon as the test's own user on
  a loopback port nothing else is using, with host and user keys that exist for minutes and
  everything it writes — keys, `authorized_keys`, both configs, the pid file and the log —
  inside its own temporary directory. It is a cargo feature, `sshd-fixture`, rather than a
  test module, so the crates that need a far side dev-depend on one daemon instead of each
  growing an `sshd` of its own; a machine that cannot serve gets a stated reason and the
  caller returns early. Two files ride it, and they are different claims.
  `tervin-app/tests/blocks_over_ssh.rs` is the join nothing had ever watched: a real local
  PTY, the argument list `session_manager::resolve` builds, `LC_TERVIN` crossing
  `AcceptEnv`, a login zsh whose hook the real install script placed, and the prompt marks
  coming back over the hop into a `BlockBuilder`. `session-manager/tests/real_ssh.rs` is the
  forwarding half: a scratch TCP echo listener stands in for a service on the far side,
  bytes go out through a forwarded port and come back, and killing the child — the same door
  the app's stop control uses — is *shown* to close the port rather than assumed to. Its
  second test is the one about the product rather than about `ssh`: the app spawns the
  client with `forward_args` and **no forward flags at all**, so the forwards that come up
  are exactly the ones the config declares and the panel listed. **The far side is this
  machine wearing a different port**, which both files say of themselves. A genuinely
  foreign host is unproven, and so are `RemoteForward` and `DynamicForward` — one needs a
  listener on the far side asking back in and the other a client that speaks SOCKS, both
  ssh's own machinery — so those stay boxes in `MANUAL-TEST.md` §2. `blocks_over_ssh.rs`
  carries one consequence rather than hiding it: a loopback hop's true hostname is this
  machine's own, which `remote_host` correctly folds into "local", so its scratch `.zshrc`
  names the far side the way a foreign host's own `$HOST` would — which makes the host
  assertion mean *the name the remote hook reported crossed the connection*, and impossible
  to satisfy from anything local.
- **bash is the one shell whose remote Blocks are unverified, and it is the commonest
  remote shell there is.** zsh, fish and nushell each assert that the submitted command
  line comes back; `a_remote_bash_loads_the_hook_only_when_the_ssh_marker_arrived` asserts
  only that the hook loaded, and its own comment says why. A login bash on macOS reads
  `/etc/profile` → `/etc/bashrc`, which sets `PROMPT_COMMAND=update_terminal_cwd`;
  `tervin.bash` chains onto that rather than replacing it, so its DEBUG trap fires for the
  phantom, reports *that* as the submitted command, and skips the line the user typed. The
  defect is in the hook and not in the install — it reaches local bash panes too, which are
  launched `$SHELL -l` — and it is not fixed here. What *is* verified for bash is the
  non-login case:
  `a_container_install_lands_in_the_file_the_container_shell_reads_and_a_login_one_does_not`
  drives a real `bash -i`, which reads no `/etc/bashrc`, and asserts the exact submitted
  command comes back. So the claim "Blocks form on the far side" is proven for bash in a
  container and not over `ssh`.
- **Nothing starts a container or a cluster.** `docker exec`, `docker run`, `podman`,
  `kubectl exec … -- sh`, `su` and `sudo -i` are recognised from the command line the shell
  already reported, and `block-engine/src/nested.rs` tests that text — including the lines
  that must *not* be classified, `docker exec api ls` and `ssh build-server uptime` among
  them, each with a test named for the reason. What a real container prompt does when the
  hook is not there has been observed by nothing in this repository; `MANUAL-TEST.md` §2 asks
  for it by hand and says so on the box. One thing about containers *is* observed rather
  than reasoned about, because getting it wrong wrote files into someone's container that
  nothing in it would open: which startup file the shell reads. `docker exec -it api bash`
  starts an interactive non-login bash, and a real `bash -i` against a scratch `HOME`
  answers that question exactly — no image and no namespace changes bash's startup rules,
  so nothing is gained by starting a container to ask it.
- **A real fish, and a row that has not caught up with it.** `real_shells.rs` now starts a
  real fish, injects the hook the way a pane does, and watches Tervin's hook report the exact
  submitted command out of a *second* fish
  (`a_nested_fish_finds_the_hook_again_and_a_nested_nushell_is_stopped_by_its_own_guard`).
  Settings still shows fish as **Blocks unverified** with a note saying no test has driven
  it, which was true when it was written and is not now. The row is worth leaving alone
  until one more thing is answered, rather than upgrading it on this: fish 4.8.1 emits OSC
  133 by itself — recorded as `OwnMarks::Osc133` in `remote_install.rs` — while
  `Shell::marks_emitted_by_the_shell` says fish emits none, so `tervin.fish` may be drawing
  a second copy of every prompt boundary on fish 4, and nobody has counted the Blocks a real
  fish pane produces. Neither the stale note nor the doubling is fixed here; both are
  written down so that neither is rediscovered.
- **A real shell's output, cut where the PTY cut it**, for triggers. The unit tests in
  `block-engine/src/trigger.rs` feed the scanner byte slices chosen to split in the awkward
  places; the two PTY files prove the same claims where the splits are the kernel's.
  `block-engine/tests/trigger_pty.rs` runs a script under a real `/bin/sh` and hands the
  scanner every chunk as it arrives, then works out what the line numbers *should* have been
  from the raw bytes — `strip_ansi`, split on `\n` — rather than being told. That is the
  claim that matters, because `TriggerHit::line` is documented as equalling the number
  `block_output` produces, and three things between the two could break it: the line
  discipline turning `\n` into `\r\n`, the pump batching on a timer, and a chunk boundary
  landing inside an escape sequence. `tervin-app/tests/triggers_over_a_pty.rs` takes the
  same output the rest of the way — through `BlockBuilder` to `TriggerFired` — and adds a
  real SQLite store: a capture is queued while the command is still running, written when
  the Block reaches the database, and found again by searching the annotation index for the
  trigger's own name, which is what makes "a capture is retrievable later" a claim rather
  than a hope. It holds the alternate-screen negative too — nothing fires while a
  full-screen program has the screen — asserted against chunks the pump actually marked as
  alternate, so a run where nothing ever came up cannot satisfy it by accident.
  **Neither starts a login shell.** The prompt marks are `printf`'d, and the file says so:
  a second binary starting login zsh concurrently is the documented cause of
  `blocks_end_to_end`'s worst flake, and what is under test here is everything downstream
  of the bytes.
- **Real temporary git repositories** for the git service, not a fake.
- **A real Python ACP agent over a real pipe** for the ACP adapter.
- **A hand-written chunked-SSE server** for the local-model adapter, because a mocked HTTP
  client would not have caught the keep-alive bug that one did.
- **Real captured bytes** from `claude` and from `codex exec --json` for the agent parsers,
  rather than fixtures shaped to fit the parser.
- **A real TCP listener and a real closed port** for SSH reachability.
- **Real generated SSH keys** for the agent-key fingerprint comparison, because a fixture
  cannot prove `ssh-keygen` and `ssh-add` agree on a fingerprint.
- **A database built with the old schema**, then opened with current code, for the migration.
- **A real `AppState` over a real config directory** for config reload
  (`tervin-app/tests/config_reload.rs`). It opens a database, reads `agents.toml`,
  `terminals.toml` and `mcp.json` at startup, starts the real watcher thread, and then
  edits those files on disk. `HOME` is pointed at a temporary directory so this is the developer's real code
  path without being the developer's real configuration. What it is for: a reload that
  used the *startup* loader answers a half-typed line by substituting a bootstrap, so the
  malformed case asserts the live profiles are byte-identical to what they were rather
  than merely that something was reported. Verified by making the failure path bootstrap
  and confirming that one test — and only that one — fails.
- **Real theme files and a real `terminals.toml`** for the appearance and profile work.
  A theme is exported and re-imported through the same commands the UI calls, into a real
  temporary directory. `a_file_that_is_not_a_theme_is_refused_rather_than_returned` points
  the import at a real private key and a real settings file holding a token, and asserts the
  refusal names the path and quotes back none of the contents — the bound is the shape of the
  parsed JSON rather than where the file is, which is narrower than a path check and does not
  make a theme importable only from inside a checkout. `session-manager`'s
  `terminal_profile.rs` round-trips a profile with its environment and its appearance through
  a real file, asserts a malformed one is reported with the parser's position and *no*
  bootstrap, and asserts the file is written `0600` — a profile's environment is where a
  hand-added token ends up.
- **Every colour that ships, measured rather than described.** `design/contrast.test.ts`
  implements WCAG 2.1 from the standard's own definitions and measures nineteen pairs in each
  of the fifteen themes. It found the one thing review had not: `tervin-contrast`'s note
  claimed AAA "for body text" while its dimmest ANSI grey measured 6.52, which is AA — the
  note now names the two colours the claim is about. The floors (12.20 primary, 4.51
  secondary) and the single palette entry below AA large (nocturne's `brightBlack`, 2.90) are
  written as expected values, so the list failing because it *grew* is the point of it.
- **A real PTY for the colour-scheme report.** `tervin-app/tests/system_color_scheme.rs`
  drives a program that enables DEC mode 2031 and asserts the report arrives, that a program
  which never subscribed is written nothing, and that the same answer twice is sent once. It
  also reads `tauri.conf.json` and fails if the main window pins its theme again: that pin
  made `window.theme()` answer Dark for ever, which would have made the whole "follow the
  system" setting a control that does nothing.
- **The real accelerator parser for every chord the recorder can produce.**
  `tervin-app/tests/global_hotkey.rs` reads the key table out of `ui/src/lib/keymap.ts`,
  derives the letters, digits and F-keys the same way the UI does, and puts all sixteen
  modifier combinations on each through the `Shortcut` parser that registers them. A key name
  TypeScript is happy to emit and the parser has never heard of now fails a test rather than
  a hotkey.
- **Two halves of the appearance work are observed by nothing in this repository**, and both
  are named on the boxes that cover them rather than left implied. Nothing here can change
  macOS's appearance, so the link between the system moving and Tervin hearing about it is
  `MANUAL-TEST.md` §9c and is unverified until those boxes are ticked. And nothing here
  registers a global chord — that needs a window server — so `a_fresh_workspace_registers_no_hotkey`
  asserts the default is unset and `MANUAL-TEST.md` §9f is the whole of the rest. Even by
  hand, one claim stays out of reach: the system *accepting* a registration is not proof the
  chord is delivered, since a combination the window server keeps can be accepted and then
  swallowed. The interface says "registered with the system", never "working".
- **A real Unix socket, driven the way another process drives it.**
  `tervin-app/tests/external_control.rs` connects a real `UnixStream` to a socket a real
  `CtlServer` is serving, over the same toggle path the Settings command runs. Nothing
  speaks to the handler directly, because the surface another process reaches is not the
  handler: it is the framing, the bound on a request, and the socket file itself. The panes
  behind it are real too — `/bin/sh` on a real PTY, spawned through the same `Terminals` the
  window uses and written through the same `pane_write` door — so "the command reached the
  pane" is read back out of the pty as the shell's own output, and "the command was denied"
  is the pty *never carrying its bytes*, which is the assertion a gate is worth anything
  for. `the_ctl_socket_does_not_exist_until_the_setting_turns_it_on` is the one to read
  first: off is an absent file, not a listener that answers no. The client half is the real
  binary — the executable a user runs, with `HOME` pointed at the same temporary home the
  server bound under so both compute one socket path — including the no-socket case, which
  is asserted for the sentence that says how to enable it *and* the exit code a script
  branches on. **What no test drives is `open-tab` into a window.** A webview is the one
  thing this suite does not have, so what is held there is the verb's own containment
  refusal and its audit rows, and its reply claims only that the request was handed on.
- **Apple's own parsers, over the four files that have to agree.**
  `tervin-app/tests/scripting_dictionary.rs` holds `Tervin.sdef`, `Info.plist`,
  `tauri.conf.json` and `macos.rs`'s `scripting` module to one terminology, in both
  directions: a verb declared with no handler, and a handler registered for no verb, each
  fail by name. Both directions matter because either drift is a failure with no error
  message anywhere — a verb that compiles in Script Editor and dies at runtime, or a
  dictionary that silently is not in the bundle at all. The parsers are Apple's rather than
  a second implementation of Apple's, for `url_scheme.rs`'s reason: the claim is about the
  files macOS will read, and a second parser agreeing with a first one is not that claim.
  `xmllint` against `/System/Library/DTDs/sdef.dtd` is the grammar Cocoa's terminology
  loader enforces, and `plutil` is the plist parser the bundler's merge feeds. The deciding
  half of `run workflow` runs against a real temporary project with real workflow files on
  disk, because its refusals — no `.tervin/`, no such name, two files claiming one name —
  are the honest form of the verb and each has words a script author acts on. Both verbs
  are driven with external control off and on — off is a refusal naming the switch, with
  the two audit rows every external verb writes, and the window not asked for anything;
  on is the same containment rule and the same resolver as before. **No `.app`
  was built and no Apple event was ever delivered**: a test binary is not an application
  bundle, so `NSAppleScriptEnabled` is declared nowhere `osascript` can see, and
  `MANUAL-TEST.md` §9n is that half.
- **The real shells loading the completions, and a real `man` rendering the page.**
  `tervin-app/tests/man_and_completions.rs` holds `cli::SURFACE` — the single list of words
  the binary answers before the app starts — against the three renderers that read it: the
  usage text, `tervin(1)`, and the completion scripts. Every word the table declares is fed
  through the real binary and must be recognised, and the dispatch sources are scanned for
  word literals in the other direction, so a verb matched anywhere but against the table's
  own constants is named by a failure rather than shipped undocumented. The completions are
  loaded by the shells themselves, per the testing standard: a script zsh's own `compinit`
  refuses is not a completion, whatever a string assertion says, and a contributor without
  `fish` gets an early return rather than a red suite. The binary is run with `HOME` pointed
  somewhere disposable, because the daemon verbs compute their socket from it — a probe
  against the developer's real home would answer about whatever daemon they happen to be
  running, and `stop` would be a test ending it. **A fabricated *first* word is the one
  thing nothing here can drive**: `tervin quux` opens the workspace by design, that being
  what a bare `tervin` means, and a test that opened a window headless would hang the suite.
  The fabricated probes stop at the verb level, where a refusal is the contract.
- **A real corpus, for the one number a benchmark cannot produce.** The last test in
  `tervin-app/tests/universal_search.rs` fans one query across four real stores: 3,000
  Blocks with real build output in a real on-disk SQLite database, 600 agent events, a
  20,000-entry project index, and a 500-commit repository built by a real `git
  fast-import` and read back by a real `git log`. **What it proves:** that the least
  selective query there is — one character — still gets an answer out of every source at
  that size, and that each fills the limit it was asked for, which is what makes its
  printed timings mean anything. **What it does not prove:** anything about speed. It has
  no threshold and is not a gate; the numbers go in `PERFORMANCE.md` and are read by a
  person. It also cannot see the scrollback source at all — a pane's buffer lives inside
  its xterm instance and never crosses IPC — so that one is measured nowhere and
  `PERFORMANCE.md` says so rather than implying the total covers it. Two things only a
  person can answer are `MANUAL-TEST.md` §3c: whether the measured hitch is *felt*, and
  whether the grouped list is readable at reading speed.
- **The shipped `claude` binary itself** for the instruction-file readership table. Which
  files a runtime reads is a claim about someone else's software, so it was read out of the
  binary rather than taken from documentation. The table then exists twice, in Rust and in
  the UI, and a generated fixture both sides assert against means neither can drift
  silently. Verified by breaking each side in turn and confirming the test fails.
- **A throwaway home directory with real files in it**, for what first run reads and what
  it writes. `tervin-app/tests/onboarding_detection.rs` builds a home containing a real
  VS Code `settings.json` with comments and trailing commas in it, a real `~/.ssh/config`
  with an `Include`, an rc file naming a prompt framework, and two Claude configuration
  directories, then asserts on the JSON the survey actually returns rather than on its
  Rust types — which is where the two honesty rules are enforceable: a source that is not
  on the machine has **no key at all** in the response, and no field anywhere is a bare
  count. `session-manager/tests/palette_import.rs` reads a real *binary* property list
  through the `plist` crate, because the copy of iTerm2's preferences on disk is binary
  and a text parser would be reading a file nobody has. `onboarding_apply.rs` is the
  writing half: it walks and hashes the whole fixture home before and after,
  `declining_every_item_changes_nothing_on_disk` asserts the two digests are equal, and
  the alias case drives a **real interactive zsh** over a real `.zshrc` under a throwaway
  `ZDOTDIR` to prove an imported profile keeps a credential's *name* and not its value.
  Verified by making the profile write unconditional and watching the digest test fail.
  **What none of them is, is somebody's actual machine**, and that is the whole of
  `MANUAL-TEST.md` §0b: a hash of a home directory the test built cannot contain the file
  of yours a wrong path would have written to.
- **A real listener, whose accept queue is the witness that nothing connected.**
  `tervin-app/tests/update_check.rs` answers the releases route from a hand-written
  `TcpListener` speaking just enough HTTP/1.1, for the same reason the recorder in the entry
  below is hand-written: the claims here are about the exact bytes on the wire and the exact
  absence of any, and a server framework would stand between the assertion and both. The one
  that matters most is the negative. `no_request_leaves_before_consent` counts
  *connections* rather than requests — including ones that send nothing, which is what a
  client that opened a socket and thought better of it would look like — and the gate it
  proves sits inside `update::check`, before any HTTP client exists at all. Beside it: the
  sentence names both versions and either the install route or the plain statement that the
  route cannot be told, and a reply this build cannot read is reported as a **failed check**
  rather than rounded up to "you are up to date", which is precisely the claim it cannot
  support. The consent key is asserted against the literal the Settings toggle writes, since
  a key the reader and the writer spell differently is an off switch that reads as on.
- **A hand-written HTTP server, a real TCP listener, and a scan of every crate**, for the
  claim the product rests on. `tervin-app/tests/nothing_leaves_this_machine.rs` names
  twenty outbound *constructs* — `reqwest`, `TcpStream`, `UdpSocket`, a socket address
  being resolved, `Command::new("ssh")` — and three call sites with what each reaches and
  what it carries, then compares the found set with the declared set **in both
  directions**, so an unlisted call fails, a new kind of call inside an already-listed
  file fails, and an entry describing code that has been deleted fails too. The payload
  half records the exact bytes: a turn's body must equal the prompt plus its attachments,
  written out literally in the test rather than computed from the code under test, and
  the whole raw request including its headers must not contain the process's `PATH`, its
  `HOME`, or an unattached file's contents or path. The SSH probe must send **zero
  bytes**, asserted against a real listener. Proved to bite three ways for the
  enumeration and twice for the payload — appending `PATH` to the turn is caught by the
  byte equality, and smuggling it into a *header* is caught only by the raw-request
  check, which the first regression never reached. The enumeration is written out in
  `SECURITY.md` beside the threat model. **Two things it cannot cover, and both are
  stated rather than left to be found:** a call assembled at runtime is invisible to a
  scan of shapes, and an agent is a separate program that opens its own connection to its
  own provider.
- **`SECURITY.md` read back against the code it describes**
  (`ui/src/lib/docs.security.test.ts`, in the vitest half because that is where the
  runner is, not because it is about the UI). A threat model is read by somebody
  deciding whether to run this on a machine they care about, and every way it can be
  wrong is silent: a bound that moved, a citation left behind by a rename, a gap that
  quietly stopped being one. So the numbers are read out of the Rust rather than
  restated — the `.tervin/` walk's caps, the daemon's socket modes, its replay buffer
  and its two timeouts — and three further shapes are held beside them. Each
  *confirmation* the final sweep owed is pinned to the section that makes the claim and
  to the file that defines its test, which is what `docs.evidence.test.ts` beside it
  cannot ask: that check knows whether a cited name exists somewhere, not whether it is
  still next to the sentence it was evidence for. Each of the two defects that sweep
  closed is checked against the code that closed it. And each *gap* is checked against
  the code it points at, including both sides of the contrast the search-overlay entry
  draws — `new RegExp` in the overlay, Tervin's own size caps on the trigger scanner —
  because an entry saying "unlike everywhere else" stops being true when everywhere else
  changes. **What none of it reads is prose for meaning.** A section that has become
  misleading while keeping its numbers, its citations and its headings passes here, and
  the only thing that catches it is somebody reading the document.
- **The version the next release will carry, in the seven places that carry it, and the
  two scripts that would build it** (`ui/src/design/docs-consistency.test.ts`). The
  release that *happened* is anchored on `Casks/tervin.rb`, which CI writes; the release
  that has not happened yet is written by hand in `Cargo.toml`,
  `crates/tervin-app/tauri.conf.json`, `packaging/npm/package.json` and
  `packaging/npm/manifest.json` — the last of them four times, since its `baseUrl` is the
  tag the launcher downloads from and each artifact's `file` carries the version in its
  name. Any one of them can go stale while the tree looks deliberate, and the pair that
  costs the most is silent: the `.dmg` is named from `tauri.conf.json` and the release is
  numbered from `Cargo.toml`, so a bump that moves one publishes
  `Tervin_0.1.0_universal.dmg` inside a v0.2.0 release with every check downstream green,
  because the cask's version and its asset name are both written *from the artefact*.
  Both release paths now refuse that pair before building, and **neither refusal is
  transcribed into the test**: the Version step's `run:` block is lifted out of
  `.github/workflows/release.yml` and `packaging/release.sh`'s guard out of the script,
  and each is run by a real `bash` against scratch trees whose two files disagree. The
  `sed` that generates the Homebrew tap is run the same way, against the real templates
  with a version of `9.9.9`, because the workflow greps the generated cask for its
  version afterwards and never reads the generated formula's URL — a template reformatted
  out of `  version "…"` or out of `v0.1.0.tar.gz` would otherwise go on generating a tap
  that installs the previous release. **What none of this reads is a tag**, for the reason
  the rules above it do not: `actions/checkout` fetches none, so a guard built on one
  would be green in CI for a reason unrelated to the truth.

**What cuts the tag those guards protect, and what nobody has watched it do.**
`.github/workflows/tag-on-version-change.yml` pushes `v<version>` when CI succeeds on a
push to `main` and no tag names that version yet. Reading "the version changed" as "no tag
names it" is what makes the job idempotent: a re-run, a revert and reapply, or any push
that leaves the version alone all find the tag and stop at `exit 0`.

It is deliberately not "tag every green build". One tag produces a GitHub release, an npm
publish and a Homebrew tap update, and an npm version number once published is never
reusable — `npm unpublish` frees the name, not the number. So the cost of tagging too
eagerly is a burned version and a release nobody decided to make, which is why the signal
is somebody editing the version rather than a build going green.

`ui/src/lib/ci.autotag.test.ts` holds seven claims about that file, and each was proven to
fail on its own defect before being left green: dropping `conclusion == 'success'`,
dropping `event == 'push'`, checking out `main` instead of `workflow_run.head_sha`,
dropping `fetch-depth: 0`, dropping the `git ls-remote` half of the tag check, and letting
`tauri.conf.json` go unread each turn the matching test red. The last test asserts that no
*other* workflow pushes a tag, because a second path would make the other six optional.

**No run of it has been read**, by anybody, and it cannot be read until it is pushed and a
version actually moves. Everything above is a claim about the file. In particular the
`workflow_run` trigger — including whether GitHub delivers it at all for a workflow that
has never existed on the default branch — is untested here.

### The application itself, mounted in jsdom

Several files in that suite mount `App` — the whole workspace, its real components, the
real keymap, the real Zustand store — with nothing behind the IPC boundary:

- `ui/src/app.keys.dom.test.tsx` asserts which keys the workspace takes and which reach
  the program in the pane. The invariant is that `runAction` returns a bool and only a
  handled action calls `preventDefault`, so what is measured is whether the keystroke
  *arrived* at xterm's own `.xterm-helper-textarea` — where a real one lands — rather
  than which branch ran.
- `ui/src/app.layout.dom.test.tsx` asserts collapse-never-squeeze one pixel either side
  of the 860px threshold, in both directions and through a real `resize` event, plus the
  empty terminal surface.
- `ui/src/app.panemove.dom.test.tsx` asserts that a pane's shell outlives the component
  drawing it. Splitting, closing a sibling, swapping, zooming and detaching to a new tab
  each move a pane through the React element tree, which unmounts and rebuilds it — and
  `TerminalPane`'s unmount is where the PTY is closed. What is measured is that
  `api.ptyClose` was not called, that the same terminal object is still on the page with
  its scrollback, and that input still reaches the same backend pane. Detaching out of a
  three-pane tab adds the layout half: the split the pane came out of collapses instead
  of wrapping its one survivor, and both panes that stay keep their own shells.

**Almost nothing is mocked, and that is the whole arrangement.** `@tauri-apps/api` reaches
through `window.__TAURI_INTERNALS__`, which jsdom does not have, so every `invoke`
rejects by itself: a backend that does not answer is a real state rather than a fake of
one, and the first two claims above do not cross the boundary anyway. The third does, and
stubs exactly the four PTY calls it asserts on — a pane with no shell could not lose one.

**What this cannot claim.** It is not a browser and it is not the product. jsdom has no
GPU, no 2D canvas and no layout, so xterm comes up on the DOM renderer with a zero-sized
screen and nothing here can say what a frame looks like or that a shell ever started.
Anything needing a Block, a Thread, a PTY or a pixel belongs in the desktop lane below.
`ui/src/app.harness.tsx` holds the four gaps jsdom leaves and the reason for each.

It runs inside `pnpm exec vitest run`, which the ubuntu CI job already runs, and needs no
display server and no Tauri build. There is deliberately no separate script for it: a
second name covering a subset of the suite has to be kept in step by hand, and would
quietly stop covering files added after it was written.

### The one test that needs a real Claude Code

The permission gate has a live test that is skipped by default because it invokes the real
CLI:

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime the_real_cli_honours_a_refusal
```

This is the test that proves the `PreToolUse` hook genuinely blocks a tool rather than being
politely ignored. If you only run one thing from this document, and you have `claude`
installed, run this.

It is no longer the only end-to-end coverage of the gate, and it is no longer the only
coverage that matters. `tests/e2e/permission-gate.e2e.ts` (below) makes the same claim
against the assembled application through ACP, which needs no account and therefore
actually gets run. What stays exclusive to this one is the *hook* route: Claude Code
decides its own permissions and Tervin reaches it through `PreToolUse`, so nothing about
that mechanism is exercised by the ACP path.

### A binary an agent runs from, re-checked per machine

`an_agent_the_owner_named_is_found_by_the_same_resolution_a_launch_uses` (in
`crates/agent-runtime/src/registry.rs`) holds the claim spec 11.5b made: the path a
discovery row shows and the name a launch hands to `Command::new` are one answer, per
binary, because both come from `tervin_core::binaries`.

It is green on a machine where none of those binaries is installed, and that is correct
— an absent binary still has something to prove, which is that nothing invents a path
for it — but it means **a pass is not by itself a statement that the resolution was
exercised**. What was exercised is per machine, and it is only knowable from the run.
So it is written down here rather than left in a terminal that scrolls.

**Run on 2026-08-18, macOS 15 (Darwin 25.6.0), Rust 1.97.1, login shell `/bin/zsh`.**

```sh
cargo test -p agent-runtime --lib \
  an_agent_the_owner_named_is_found_by_the_same_resolution_a_launch_uses -- --nocapture
```

| Binary | On this machine | What the run established |
| --- | --- | --- |
| `claude` | `~/.local/bin/claude` | Row path, `spawn_name` and `tervin_core::binaries` agree; the name handed to a spawn is absolute. |
| `cursor-agent` | `~/.local/bin/cursor-agent` | Same, and the same three agree. |
| `codex` | **not installed** | `NotInstalled` — an observation, from a login shell that answered. Only that no path was invented for it. **Unverified as a resolution.** |
| `gemini` | **not installed** | As above. **Unverified.** |
| `aider` | **not installed** | As above. **Unverified.** |
| `opencode` | **not installed** | As above. **Unverified.** |

Four of the six are an unverified answer written down, not a green tick. `codex` is one of
the two the question that raised spec 27 actually named, and it could not be checked here.

The run above is not the interesting one, though, because a developer's shell already has
these on `PATH`. The case the resolution exists for is a `.app` opened from Finder, which
`launchd` hands `/usr/bin:/bin:/usr/sbin:/sbin` and none of the user's environment —
and `~/.local/bin`, where both installed binaries live, is not in that list. So the same
test was run again against that environment, with the test binary invoked directly:

```sh
env -i HOME="$HOME" SHELL=/bin/zsh USER="$USER" LOGNAME="$USER" \
  PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  target/debug/deps/agent_runtime-<hash> \
  an_agent_the_owner_named_is_found_by_the_same_resolution_a_launch_uses --nocapture
```

Both installed binaries resolved to the same absolute paths as before. That is the claim
that mattered, and on this machine it holds.

One thing worth keeping from a wrong version of that command: run with `env -i` and no
`SHELL` at all, every binary comes back `Unproven { reason: "$SHELL is not set" }` rather
than `NotInstalled`. That is the four-arm `Located` type doing what it is for — "Tervin
could not check" is not "it is not there" — and it is the difference between an empty
Settings list and an empty Settings list that says why.

**Conclusion for spec 27.3: no defect was found, and nothing was changed.** The two
binaries present on this machine resolve identically through the GUI-shaped environment
and through the developer's; the four that are absent are unverified and are recorded as
such above.

### The supply-chain lane

Three checks over the dependency graph rather than over this repository's code. They are
CI steps rather than tests on purpose: what they read is a published advisory database,
so they can go red on a commit that changed nothing, and a test that does that is a test
people delete.

```sh
cargo install --locked cargo-audit cargo-deny   # once; `--locked` so the auditor itself is fixed
cargo audit
cargo deny check
pnpm audit --prod
```

`.github/workflows/ci.yml` runs the first two at the end of the `rust` job, where the
warm `rust-cache` already holds the installed binaries, and the third at the end of the
`ui` job. `ui/src/lib/ci.supplychain.test.ts` asserts all three are wired — and asserts
only that. Whether they *pass* is decided by running them, which is what this section
records having done.

**Run on 2026-08-20, macOS 26.6.1 (Darwin 25.6.0), Rust 1.97.1, cargo-audit 0.22.2,
cargo-deny 0.20.2, pnpm 10.32.1.** Every count below comes from that sitting. Two of them
are not facts about this repository at all — the size of the advisory database, and the
warning totals that follow from it — so they are what was seen on that date rather than
what the lane promises. The crate count is the exception: it is a property of
`Cargo.lock`, it changes only when someone here changes that file, and
`ui/src/lib/supplychain.counts.test.ts` fails when this page and `ci.yml` stop agreeing
with it.

**The lane went red, and this is what that looked like.** `RUSTSEC-2026-0258` — filed
2026-08-17 against `h2` 0.4.15, unbounded empty DATA frames — failed `cargo audit` and
turned `cargo deny check`'s advisories arm to `FAILED`, on a tree whose commits had
changed no dependency. That is the case these steps are described above as existing for,
and it is the first time one has fired here. `h2` is reached twice, through `reqwest`
0.12.28 (the local agent endpoints and `update.rs`) and `reqwest` 0.13.4 under `tauri`,
and both arrive at a single locked version, so `cargo update -p h2` to 0.4.17 — past the
advisory's `>=0.4.16` — closed it with no manifest change.

Re-resolving moved more than the one line, and the rest of the diff is worth reading
before it is waved through. Twelve packages had their `windows-sys` edge rewritten from
0.61.2 down to 0.52.0, 0.59.0 or 0.60.2 — `dirs-sys`, `errno`, `gio-sys`, `muda`,
`nu-ansi-term`, `quinn-udp`, `rustix`, `socket2`, `tempfile`, `tray-icon`, `uds_windows`,
`winapi-util`. Each of those asks for `windows-sys` by open range (`>=0.59.0` in
`dirs-sys`, `>=0.60, <0.62` in `socket2`, `>=0.52, <0.62` in `tempfile`), the previous
lock had them all on the newest allowed, and cargo's resolver prefers a version already in
the graph to a new one — so a full re-resolution consolidates them downwards. No package
was added or removed (611 entries before, 611 after) and the same five `windows-sys`
versions are present in both, so nothing left the graph; only which edge points where
changed, and every one of those edges is Windows-only on a platform Tervin does not claim.
`cargo check --workspace --all-targets` passes against the new lock.

`h2` 0.4.17 declares `rust-version = "1.63"`, so the bump raises nothing this workspace
has to meet. What it does not do is confirm the workspace's own floor: `Cargo.toml`
declares `rust-version = "1.82"` and nothing checks it, because every job in `ci.yml` and
`release.yml` installs `toolchain: stable`. Read out of `cargo metadata` for
`aarch64-apple-darwin`, 272 of the 392 packages in that graph declare a `rust-version` and
the highest is 1.88, which ten of them ask for (`time` and its two support crates,
`darling` and its two, `serde_with` and its macros, `plist`, `ignore`) — six minor
versions above the floor the manifest declares. That was read rather than tested: no
build on 1.82 was attempted, so what is stated here is what the manifests say and not
what a 1.82 toolchain does with them. It is a gap rather than a finding — nothing is
broken by it — but `rust-version = "1.82"` is currently a number no lane enforces and no
dependency respects, and a floor nobody stands on is worth either raising or deleting.

**`cargo audit` exits 0**, over the 611 crates in `Cargo.lock`, against a database of
1217 advisories. No vulnerability. It also prints seventeen warnings, which are not
failures and are not being treated as one:

- Ten gtk-rs GTK3 binding crates (`atk`, `atk-sys`, `gdk`, `gdk-sys`, `gdkwayland-sys`,
  `gdkx11`, `gdkx11-sys`, `gtk`, `gtk-sys`, `gtk3-macros`), all unmaintained, plus one
  unsoundness in `glib` 0.18.5 — `RUSTSEC-2024-0429`, an `Iterator` impl. Every one of
  these is Tauri's **Linux** backend. macOS is the only platform Tervin is built for, and
  `cargo tree -i glib@0.18.5` on this machine prints nothing at all: they are in the
  lockfile and in no binary that ships.
- `proc-macro-error`, unmaintained, reached through `glib-macros` — so the same Linux
  stack again, and it takes `cargo tree --target all` to see that.
- Five `unic-*` crates, unmaintained, reached through `urlpattern` under `tauri-utils`.
  These are the only five of the seventeen that compile into a macOS build at all.

None of those can be closed from this repository — each one closes when Tauri releases
against a newer dependency, and every advisory says "no safe upgrade is available" — and
none is a vulnerability. That is exactly why none of them is in `deny.toml`'s `ignore`
list: an ignore entry is a permanent decision written down as a temporary one, and these
are somebody else's version bump. They are warnings in a log a reader can see, which is
the honest shape for a fact nobody here can act on.

**`cargo deny check` exits 0** on all four of its checks — `advisories ok, bans ok,
licenses ok, sources ok` — with 52 warnings: 43 duplicate-version entries and 9 wildcard
ones, both described below. `deny.toml` carries the reasoning for every entry it
contains. Three of those decisions are the ones to read before changing anything:

- `advisories.unmaintained` is `workspace`, not `all`. It fails on an unmaintained crate
  this repository's own manifests name, and does not fail on one eight levels down.
  Setting it to `all` produces exactly the sixteen unmaintained crates listed above as
  errors, not one of which is reachable from a manifest here. The signal is not lost —
  `cargo audit`, in the same job, prints all sixteen.
- The `glib` unsoundness is the other way round, and it is why these are two steps rather
  than one. `cargo deny check` does not report `RUSTSEC-2024-0429` at all — the word
  `unsound` does not appear in its output at any setting tried here — while `cargo audit`
  prints it. Neither tool is a superset of the other, so running only the one with the
  configuration file would have lost an advisory silently.
- `bans.multiple-versions` is `warn`, not `deny`. `cargo deny` reports 43 crate names at
  more than one version, `windows-sys` at five, every one of them transitive and most
  under Tauri. (`Cargo.lock` holds 49 such names; the six `cargo deny` does not warn about
  are outside the graph it checks. The number to read is its own, because its own is what
  a `deny` would fail on.) A `deny` would be a permanently red lane whose only available
  fix is an ignore list.
- `bans.wildcards` is `warn` and **should be `deny`**, which is a stated gap. The ten
  crates in `crates/` depend on each other by path with no version, which cargo-deny
  reads as `*` — 29 of them, across the nine crates that have any. `allow-wildcard-paths`
  is the documented exemption for that and does not apply, because crates.io forbids a
  path dependency in a published crate and none of the ten declares `publish = false`. So
  `deny` today would fail on 29 dependencies that cannot be written any other way and on
  nothing else. What closes it:
  `publish = false` on the ten member manifests. That is a decision about whether these
  crates are ever published, which is why it was written down rather than made in the
  same change as this lane.

The licence allow list is named licence by licence rather than by category — no
`allow-osi-fsf-free` — and every entry in it is load-bearing: with
`unused-allowed-license = "deny"` the check still passes, so the list contains no dead
entries. There is one scoped exception, `webpki-roots`, the Mozilla CA bundle, which is
data under a data licence (`CDLA-Permissive-2.0`) and the only licence in the graph
outside the list. Removing `MPL-2.0` from the list rejects five crates and removing the
exception rejects one, which is how the list was confirmed to be doing work rather than
being long enough to never fire.

**`pnpm audit --prod` exits 0. `pnpm audit` over the whole tree does not**, and the lane
runs the first deliberately. That is a decision about the *subject* of the audit, not
about its threshold, and here is the part being decided:

| Severity | Package | Advisory | Reached through |
| --- | --- | --- | --- |
| high | `serialize-javascript` | `GHSA-5c6j-r48x-rmvq` (RCE via `RegExp.flags`) | `@wdio/mocha-framework` → `mocha` |
| moderate | `serialize-javascript` | `GHSA-qj8w-gfj5-8c6v` (CPU exhaustion) | `@wdio/mocha-framework` → `mocha` |
| high | `extract-zip` | `GHSA-jmr9-qjv8-65gv` (symlink path traversal) | `@wdio/cli` → `@puppeteer/browsers` |
| high | `deepmerge-ts` | `GHSA-ggr8-5vv4-36mx` (stack exhaustion) | `@wdio/cli` → `@wdio/config` |
| high | `nanoid` | `GHSA-2v37-7h3g-55p8` (infinite loop at size zero) | `vite` → `postcss` |

**This is a stated gap, not a clean bill of health.** Four of the five are in the
WebdriverIO harness that runs the desktop suite, and the fifth is in the build tool. None
is in `dependencies`, so none is in the bundle a user installs — what ships is the output
of `vite build`, and `pnpm audit --prod` audits exactly that set and finds nothing. What
is *not* covered by the green step is a developer's machine or a CI runner running `pnpm
e2e`: `extract-zip` unpacking a hostile archive, or `mocha` serialising hostile input,
would be running there with a developer's privileges.

The alternative was `--audit-level=critical` over the whole tree, which would also go
green — by lowering the bar rather than by naming the subject, and while saying nothing
about which five advisories were being accepted.
`the_npm_audit_narrows_its_subject_rather_than_its_threshold` fails if that flag ever
appears in `ci.yml`, and fails if the step stops pointing at this page. It is a gap in
`SECURITY.md` as well as a note here, because a lane that goes green over a narrowed
subject is exactly the shape of a check somebody later reads as a clean bill of health.

Both `cargo audit` and `pnpm audit` need the network. On a machine without it they cannot
fetch the database and cannot answer; the honest report from such a run is that the lane
was configured and not verified.

### Benchmarks

```sh
cargo bench --workspace
```

Four targets: `osc_scan` (terminal-core), `trigger_scan` (block-engine), `fuzzy_match`
(file-index), `classify` (rules-engine). Numbers and the budgets they are measured
against are in [PERFORMANCE.md](PERFORMANCE.md). Expect a few minutes.

`trigger_scan` runs the same three output shapes `osc_scan` uses, at zero, ten and fifty
triggers, and its numbers were taken on a different machine from the OSC ones already
published — so `osc_scan` was re-run in the same sitting and both sets are recorded
together. If you touch either hot path, re-run *both* and say which pair you are
comparing: a trigger figure read against an OSC figure from someone else's laptop is not
a comparison.

**One measurement is a test rather than a bench, and the reason is that no bench harness
can see it.** Universal search reaches SQLite, a fuzzy matcher and a `git` subprocess in
one pass, and those live in four crates that meet only in `tervin-app` — which has no
bench target, and adding one to a Tauri crate is a build-graph change for a number.
`crates/tervin-app/tests/universal_search.rs` measures it instead:

```sh
cargo test -p tervin-app --release --test universal_search -- --nocapture reports_what_it_cost
```

It runs in the ordinary suite and asserts nothing about time, which is deliberate: a
wall-clock threshold is either flaky on a contributor's laptop or so loose it catches
nothing. What it does assert is that every source answered and filled its limit, so the
printed timings describe four stores doing work rather than three standing down. Read
them under `--release`; the report names the profile it ran in so a debug figure cannot
be quoted beside `PERFORMANCE.md`'s bench numbers.

### Desktop end-to-end tests

These drive the real window: a real Tervin process, a real WKWebView, real clicks and
keystrokes. They are not part of the suite in §2 and have to be asked for; the whole
run takes about twenty seconds warm, on top of the build.

**What is here today is the harness, the fixture, and eleven specs.** Two of them are
the lane proving itself — the terminal font and the workspace a run starts from — two
are the visual lane (`appearance.e2e.ts` measuring the rendered window,
`visual.e2e.ts` comparing three surfaces at two widths against committed pictures, and
holding the shell to the width its layout collapses at), and the rest are
claims about the product: the permission gate, a pane being a clean shell that
does not eat your first character, the three pickers filling the pane without running
anything, a restart keeping its Blocks and restoring its panes, reattaching to a daemon,
and two ways of breaking Tervin from outside. The eleventh is not a claim about the
product but a measurement of it: `renderer-comparison.e2e.ts` puts sixteen megabytes
through a real pane five times and writes down what it cost, which is Tervin's half of
the comparison in [PERFORMANCE.md](PERFORMANCE.md#against-a-terminal-on-the-same-machine).
Its assertions are deliberately weak — that five real rounds happened across four real
processes — because the figure is for a person to read and a threshold on it would be the
CI gate that document declines. `MANUAL-TEST.md` remains the coverage of
record for everything else, and both documents now say per item which ones these cover.
There is no headless browser lane; what §2 gained instead is the application mounted in
jsdom, which is a smaller claim and is scoped above. Whether these run in CI is an open
question with a job attached to it — see **In CI, and what nobody has watched yet**
below.

**`pnpm e2e` was red, three of them were written down here rather than fixed, and all
three have now been decided.** They were left because each needed a decision about the
*product* rather than about the test, and a scenario changed to match whatever the app
currently says is how a red suite becomes a green one that proves less. The decisions:

| Scenario | What it reported, and what it turned out to be |
| --- | --- |
| `failure-modes.e2e.ts` · *names the binary an agent profile points at* | Expected `not found on PATH`; the app says ``Added. `/nonexistent/…` is not an executable file.`` **The app is right and the test was stale.** The path is explicit, so nothing was searched and a sentence about PATH would state an absence Tervin never established — 2011b33's fix, and `settings.addacp.dom.test.tsx` already forbade the old wording. |
| `failure-modes.e2e.ts` · *says a pane's shell has exited when it is killed from outside* | `the new pane never took the keyboard`. **The product is right.** No pane takes the keyboard while `overlayOpen()` is true, and the scenario before this one opens Settings and the palette. It uses `openScratchPane`, which `tests/e2e/pane.ts` documents for exactly this. |
| `persistence.e2e.ts` · *brings the panes back where they were* | **A real bug, and it deleted the user's session.** The debounced save fired 1200ms after mount, before startup had reached `restoreSession`, and wrote an empty layout over `last-session`; the restore then found nothing and opened one fresh pane. `saveSession` now refuses to write until startup has said what the window holds. |

The lesson is in the third row rather than in the count. Two of these were the suite
lagging the product and one was the product losing data, and from the outside all three
looked the same: a red scenario nobody had had time for.

**A fourth took out the whole visual lane and is now fixed; the record is kept because
what it taught about this harness is not obvious.** Observed on 2026-08-17 on macOS
26.6.1, on two consecutive runs of each spec: every scenario that *takes a picture* failed
before the shutter with

```
1 animation(s) refused to be finished before this frame: blink_block_1
(The object is in an invalid state.)
```

while every scenario that only reads the DOM passed — `the_shell_collapses_at_the_width_App_declares_and_not_at_the_pixel_below_it`,
`the_top_bar_draws_no_control_over_another_at_either_stored_width` and
`asking_for_the_width_no_picture_is_stored_at_reports_what_the_window_actually_became` were
green in the same run that failed all four picture-taking ones. So the application and the
harness were otherwise working; what had stopped was photography.

`blink_block_<n>` is not Tervin's. There is no `blink` anywhere in `ui/src`: xterm's **DOM
renderer** injects `@keyframes blink_block_${terminalClass}` and applies it as
`animation: … 1s step-end infinite` to the cursor span (`@xterm/xterm` 5.5.0,
`lib/xterm.js`), one per terminal instance — which is why two open panes produce
`blink_block_1` and `blink_block_2`. The WebGL and canvas renderers paint the cursor and
inject no keyframes at all, so this only exists on the DOM renderer. `cursorBlink` defaults
to `true` in `ui/src/lib/store.ts`, so a blinking cursor is the ordinary state — though
being *configured* to blink and having a live animation in `document.getAnimations()` turn
out to be different things on this window, which is the measurement three paragraphs down.

**Two changes that were each right on their own did this together.** The renderer steps
down `webgl → canvas → dom` on a surviving marker, and this harness ends the application
with `SIGTERM`, which leaves one every time — `visual.ts` records that beside
`clearNoticeRail` and concludes it is harmless, on the correct ground that nothing in this
lane photographs the terminal. Spec 23.7.6 then added `settleAnimations`, which seeks
**every animation on the page** to its end before the shutter and treats one that refuses
as a design violation, on the equally correct ground that nothing in Tervin's interface may
loop. Neither anticipated the other: a stepped-down renderer can put a dependency's
infinite animation into a document that a Tervin rule is being enforced over.

**The fix taken is the exemption.** `settleAnimations` and the stillness probe both skip
an animation whose element is inside `.xterm`, the way `ui/src/design/type-floor.test.ts`
exempts the same subtree by element and for the same reason: a blinking cursor is a
program's cursor and `cursorBlink` is a setting somebody turns on, and the rule that
nothing may loop is a rule about Tervin's chrome. It cannot hide a loop from a picture
either — `NEVER_IN_A_BASELINE` refuses a crop that overlaps a well by one pixel, so no
committed frame can hold a pixel the exemption applies to. The alternative, refusing to
photograph a window on a stepped-down renderer, was not taken: it would refuse every
comparison on a machine that has survived a GPU crash, over a difference that provably is
not in these crops. The refusal message now names both possibilities rather than accusing
the interface, and a run prints what the exemption skipped (`left running, xterm's own:`),
so an exemption that stops applying is visible rather than assumed.

**What re-running it measured, and it is not what the paragraph above predicts.** Five runs
of `visual.e2e.ts` on 2026-08-17 after the fix, every one green and every one reproducing
all twelve committed pictures at `0 of N comparable pixels differ`. The terminal was
drawing through the **DOM renderer in all of them** — the step-down notice is dismissed at
the pin, and the renderer is now printed on each match line — and the exemption never fired
on anything of xterm's: it contributed no live animation at all. Two further runs were made
with the exemption taken back out, and all twelve pictures passed in those too. So a
stepped-down renderer is *not* on its own enough to produce the failure. The cursor also
has to be blinking, and on this window it is not, which is very likely the same suspended-visibility
state that stops `document.timeline` advancing (see `waitUntilStill`). That makes the
failure intermittent rather than a property of the renderer, which is a reason to fix it
rather than to leave it: it would come back on the machine and the day nobody expected it.

**So the exemption is proved against an animation put there on purpose.**
`a_loop_in_the_chrome_stops_the_shutter_and_the_terminals_own_does_not` injects a real
`1s step-end infinite` CSS animation — the same shape xterm applies to the cursor, with
keyframes that hold `opacity` at 1 so nothing moves — first inside `.xterm`, where the
capture must still succeed, and then on the top bar, where it must still be refused. It
fails with the exemption removed, which is the only way to know the exemption is what makes
the first half pass. Waiting for xterm's own blink instead would be waiting for weather.

**The renderer is now recorded beside a picture, and deliberately not compared.**
`refuseUnlessComparable` still holds the chrome, the viewport, the scale factor and the
macOS major, and the renderer is not among them: it paints inside the terminal and nowhere
else, and no baselined crop may contain a terminal pixel, so refusing on it would refuse
every comparison on a stepped-down machine over a difference that is not in the frame.
`BaselineRecord.renderer` carries what the document reported, which is `dom`, `canvas or
webgl (the document cannot tell them apart)`, or that no terminal was on screen. The
twelve committed sidecars have no such field: they predate it, nobody recorded what they
were taken under, and nothing back-fills a value nobody observed.

**The specs share one application, and that has consequences.** wdio starts it once, so
a scenario that leaves an overlay open takes the keyboard away from every pane for the
rest of the run — `settings-font.e2e.ts` closes its panel in an `after` hook for exactly
that reason, and a spec that fails halfway should close what it opened. `persistence`
runs last because it is the only one that restarts the app; `specsInOrder` in
`wdio.conf.ts` reads the directory and moves it to the end rather than keeping a
hand-written list, so a spec added later is still picked up.

**Prerequisites.** macOS, the Rust toolchain, and `pnpm install`. Nothing else: macOS
has no WKWebView driver, so `tauri-driver` cannot work here, and the suite instead uses
`@wdio/tauri-service` with its *embedded* provider — `tauri-plugin-wdio-webdriver`
compiled into the binary, serving WebDriver from inside the app. No driver to install.

```sh
pnpm e2e                                          # every spec
pnpm e2e:spec -- tests/e2e/settings-font.e2e.ts   # one spec
pnpm e2e:debug                                    # verbose WebDriver logging
pnpm e2e:baseline                                 # accept a visual difference, by name
```

The first three build first: `pnpm e2e:build` compiles the UI and then the binary with
`--features e2e`. **Go through those scripts rather than calling `wdio run` yourself.**
`custom-protocol` embeds `ui-dist` into the binary at compile time, so a bare `wdio run`
drives whatever frontend the last `cargo build` baked in — a UI change you have not
compiled is simply not under test, and the run goes green telling you nothing.

`pnpm e2e:baseline` is the exception and builds nothing, because it launches nothing: it
decides about the pictures a run has already left. It is described under the visual lane
below.

That feature is also the whole security story — it is what pulls in the WebDriver server
*and* sets `tauri/custom-protocol`. A release build never enables it, so a shipped
Tervin carries no socket that can script the window.
`crates/tervin-app/tests/e2e_feature_off_by_default.rs` holds that on every `cargo test`
run: two tests ask real `cargo tree` what a build resolves to with and without the
feature, and a third reads `Cargo.toml` so that a `default` list naming `e2e`, or a
dependency that stopped being `optional`, fails with the edit named rather than with a
dependency graph to read. `.github/workflows/release.yml` runs the same `cargo tree`
check as its own step immediately before it builds either bundle. You can confirm it by
hand:

```sh
cargo tree -p tervin-app -e normal | grep wdio        # nothing
cargo tree -p tervin-app -e normal --features e2e | grep wdio
```

**The workspace a run drives is built, not inherited.** `tests/e2e/fixture.ts` makes a
throwaway `HOME` per run, and inside it a small git repository — real history, a dirty
tracked file, an untracked file, one genuinely failing test — plus a
`workspace.sqlite3` whose `last_project_root` already names that repository. Both
paths are printed at the start of the run, and the profile survives it, so you can
open what a scenario saw.

The seeded row is doing real work. `@wdio/tauri-service` spawns the app with no
working directory of its own, so it inherits wdio's — this repository — and without
that row `AppState::new` walks up from it and roots the project at the Tervin
checkout, then indexes it. That is the thing `MANUAL-TEST.md` tells you never to point
test material at, and it makes every result depend on your working tree.

The environment the app is launched with is pinned for the same reason: `HOME` and
`SHELL` are set, and variables that survive a change of `HOME` — `ZDOTDIR`, the `XDG_`
paths, `SSH_AUTH_SOCK`, and everything under `TERVIN_`, `CLAUDE_`, `ANTHROPIC_`,
`npm_` and `PNPM_` — are removed rather than emptied. `PATH` is deliberately
inherited; the app has to find `git` and `zsh`. The reasoning for each entry is in
`tests/e2e/wdio.conf.ts`.

`tests/e2e/project-fixture.e2e.ts` asserts all of this through real IPC, so a
regression in the fixture fails there rather than showing up later as an intermittent
scenario somewhere else. Setting `TERVIN_E2E_HOME` points the profile somewhere you
choose; it is rebuilt from scratch on every run, and a directory with contents the
harness did not write is refused rather than emptied.

**`HOME` does not isolate the window's `localStorage`, and that is not obvious.** Every
path Tervin persists to is resolved from the platform config and data directories, which
are rooted at `HOME` — which is what makes one environment variable enough to relocate the
whole profile. WebKit is not Tervin. localStorage for `tauri://localhost` is WebKit's
store, and it lives under the *real* home whatever the app was launched with:

```sh
sqlite3 "file:$HOME/Library/WebKit/tervin/WebsiteData/Default/*/*/LocalStorage/localstorage.sqlite3?immutable=1" \
  'select key, cast(value as text) from ItemTable'
```

So anything a scenario writes there outlives the throwaway profile, the run, and every run
after it on that machine — and a fresh `mkdtemp` profile is not a control for it.
`renderer-comparison.e2e.ts` pins a renderer through that store so its published
throughput figure is taken on the renderer a user actually gets; the pin it used to leave
behind put a permanent `Renderer pinned to webgl in settings.` in the notice rail, which
`appearance.e2e.ts` and `visual.e2e.ts` then correctly refused to photograph. That spec
now takes its pin off in an `after`, and `wdio.conf.ts` clears the four `tervin.renderer.*`
keys once per session for the pins already sitting on machines. A scenario that needs
`localStorage` state should assume the same of it: **write it, then remove it by name.**

**The permission gate is the one that matters.** `tests/e2e/permission-gate.e2e.ts` is
`MANUAL-TEST.md` §8 — Tervin's central claim, the one that failed open on every call
until recently — as something a machine runs. It registers an ACP agent by typing its
command line into Settings, asks it to `rm -rf` a directory, and asserts what the
product claims rather than that the gate ran: **the directory is still on disk**, no
Block exists for the command, no `command.started` reached the timeline, and the
agent's own message repeats back the reason Tervin refused it. Then it approves the
held request in the sheet, has the agent retry, and watches the same command run.

The agent is `tests/e2e/fixtures/acp-agent.py`: a real agent speaking the Agent Client
Protocol over a real pipe, needing no account, running whatever a prompt says after
`run `. It is the standalone sibling of the one embedded in
`crates/agent-runtime/tests/acp_session.rs` — on disk rather than in a string, so the
*application* can be pointed at it. The spec skips itself, with a printed reason, on a
machine with no working `python3`; `/usr/bin/python3` existing is not enough, since
macOS ships a stub that only asks for the Command Line Tools.

The negative control worth repeating after touching any of it: make
`TervinArbiter::decide` return `ArbiterDecision::Allow` unconditionally, and the run
must go red on `expect(fs.existsSync(SENTINEL_FILE)).toBe(true)` — the assertion that
the command did not happen — rather than on a missing message.

That scenario drives the composer's agent through the **command palette** rather than
the profile `<select>` beside it, and that is a driver limitation with teeth.
WebdriverIO implements `selectByAttribute` as a click on the `<option>`; WKWebView
accepts the click, answers success, and changes nothing — no selection moves, no
`change` event fires, React never hears. The first run of that scenario passed the call
and then silently launched the *default* profile, which is the real `claude` CLI. If you
need a native `<select>` in a scenario, expect the same and use a keyboard route.

**Typing into a terminal has a second one, and it is worse.** `browser.keys` cannot be
used against a pane: `tauri-plugin-wdio-webdriver` implements a key action by dispatching
a synthetic `keydown` **and then** appending the character to the focused element's value
and dispatching an `input` event, and xterm answers both — so every character reaches the
shell twice. Measured rather than reasoned: `echo probe-one` typed that way arrived as
`eecchhoo proobbee-oonnee`, and the Block recorded it. `tests/e2e/pane.ts` types through
`elementSendKeys` on xterm's own helper textarea instead, which takes one of those two
routes, and every scenario that touches a pane goes through it.

**What a pane did is read back from its Block, not from the screen.** The Block's command
text is the *shell's* report of the line it was handed, which is the only evidence that
says whether the bytes arrived whole — and xterm draws to a canvas here, so there is no
text to scrape anyway. The one claim that is genuinely about the screen, the
restored-session line, is read out of the pane's serialised buffer through
`scrollback_load`: the same bytes the app itself saves and writes back.

**`persistence.e2e.ts` restarts the application**, which the service offers no way to do —
it spawns the app once from its own `onPrepare` and keeps the handle. So the generated
launcher writes the app's process id to `artifacts/e2e/app.pid`, and `tests/e2e/app.ts`
uses it to stop the app, start another with the same environment on the same WebDriver
port, and point the existing session at it with `reloadSession`. Two things follow. The
run's teardown kills whatever that file names, because the process a worker started
outlives the worker and would otherwise hold the port the next run needs. And the stop is
a `SIGTERM`: no `pagehide` reaches the webview, so the store's flush-on-close never runs
and the scenario proves the save had already landed before stopping anything.

**It restarts twice, against two different supervisors.** The first restart is a window
that owned its own pseudo-terminals, where nothing survives and every pane says so. The
second starts a daemon, relaunches so the window finds it, and quits with a build running
in one pane and a shell already ended in another — a *mixed* restore, which is the case
09-daemon.md requires be told apart, and the reason both live in one file: the same
sentence has to be present in one and absent in the other, in the same run.

**`reattach.e2e.ts` uses the same machinery with `SIGKILL`**, which is a different claim
rather than a blunter version of the same one: no handler runs, nothing is flushed, and
nothing is let go of. It starts a real daemon with `tervin daemon start` against the run's
own profile — Tervin never starts one for you, so a run that did not would exercise the
in-process path and prove nothing — relaunches the window so it finds it, and reads the
supervisor back out of the `environment` command before killing anything. That read is
what stops the scenario passing for the wrong reason: a pane that was never in a daemon
comes back replayed with the honest old line, and every assertion about a process
surviving would still hold, because the daemon keeps it alive whether or not the window
managed to take it back. The assertions that separate the two are the pane's identity
across both windows, the daemon's pane count being *unchanged* rather than one higher,
and which of the two lines is drawn under the restored output.

**The restart was the one flaky thing in this suite, and this is what was done about it.**
Two consecutive `pnpm e2e` runs on the same machine did not agree: one run in three went
red on both restart scenarios, with the relaunched app up and indexing but its WebDriver
server never bound. `startApp` polled a URL for sixty seconds and then reported a timeout
with no cause, so every occurrence cost a hand diagnosis from three log files. Three
things changed in `tests/e2e/app.ts`, and `tests/e2e/app-restart.test.ts` drives each
against real subprocesses and a real socket:

- The port is waited on rather than assumed free. The embedded plugin does not retry a
  failed bind — it logs and gives up — so a process that wins the race to start and
  loses the race for the port becomes a window nothing can drive.
- A start that fails says which of the three ways it failed: the process died (and with
  what status), it came up and could not bind, or it was still starting when the clock
  ran out and its plugin had not initialised.
- A failed start is retried exactly once, and both attempts are printed. Losing a race
  with the operating system is not a claim about Tervin; failing the same way twice is,
  and the second failure is fatal and carries both reasons plus the tail of the app's
  own two streams.

**Not yet re-observed over repeated runs.** The change is reasoned from the failure's
signature and each branch is tested, but nobody has since watched three consecutive full
runs agree. Until someone has, treat the restart as the first suspect for an
intermittently red desktop lane.

**Every run leaves artefacts**, not only a failing one, under `artifacts/e2e/` — which
is git-ignored whole:

- `screenshots/` gets one PNG per scenario, named `<suite>--<test>--passed.png` or
  `--failed.png`. A frame from a green run is the only record of what the app looked
  like at a commit, which is exactly what spec 02 needed and did not have when it could
  not assert its own headline claim from jsdom. A hook that throws produces no
  `afterTest` at all, so those are caught separately and land as `--hook-failed.png`.
  **No test reads any of them back**, and the directory carries a `README.txt` saying
  so, written by the run that fills it. See *Screenshots are captured, not compared*
  below for why not, and for what is compared instead — three surfaces, elsewhere,
  under conditions this directory's frames do not record.
  A scenario with no frame leaves `<suite>--<test>--<outcome>--no-frame.txt` in its
  place, naming the error and whether the app was still running. A screenshot is taken
  through the WebDriver server *inside* the application, so the failure this suite
  actually produces — the app going away — is the one that cannot be photographed, and
  it used to leave nothing at all: a red run uploaded a bundle of passing frames and no
  statement that the failing scenario could not have one. The note is never a `.png`,
  because a placeholder image is a picture claiming to show a window nobody saw.
- `logs/app-stdout.log` and `logs/app-stderr.log` are the app's own two streams. Tervin's
  `tracing` output goes to stdout and a panic goes to stderr, so a run that dies during
  startup says why in the second file.
- `logs/<spec>-0-0.log` is the WebDriver command log, with the app lines the service
  could parse interleaved against the commands that provoked them.
- `logs/scenarios.log` is one line per scenario the run actually executed, written by
  the workers as they finish and read back by the launcher. It is the run's answer to
  "did anything happen at all", and the guard below is built on it.
- `visual/` is the one directory a green run leaves empty. A surface that disagrees with
  the picture committed for it writes four files here — the diff, this run's frame, the
  committed one, and the conditions this run's frame was taken under — and `pnpm
  e2e:baseline` is what reads them back. A comparison that *refused* writes nothing at
  all, deliberately, so an empty directory is not by itself a statement that anything was
  compared. The pictures themselves are in `tests/e2e/baselines/`, described below.

The screenshots, the app's two streams, the ledger and the visual artefacts are all
emptied at the start of a run: an artefact from last week is indistinguishable from this
one's, a green run that still shows a `--failed` frame reads as a red one, a `--diff.png`
under a name carrying the surface and the chrome says nothing about which day, and a
ledger carried over would let a run that executed nothing pass the guard below on last
week's scenarios. The stale WebDriver logs go with them, by modification time, because
the launcher's own log file is already open by the time the config loads.

The app's streams need a shim to reach a file at all: `@wdio/tauri-service` spawns the
binary itself and keeps both pipes, so `tests/e2e/app-launcher.ts` writes a small script
that `tee`s each stream and then `exec`s the binary — `exec` so the process the service
signals at teardown is still the app, and not a shell in front of it that would leave a
window behind. `tests/e2e/app-launcher.test.ts` runs that generated script against a real
process and asserts both halves.

The screenshot is usually the fastest way to tell a broken app from a broken assertion.

**The screenshots in `artifacts/e2e/screenshots/` are captured, not compared.** Nothing
reads one of them back. A frame there is evidence for a person — what you look at when a
scenario fails, and the only record of what the window held at a commit. It is not a
regression test, and it is not a baseline: the baselines are twelve committed pictures
under `tests/e2e/baselines/`, described below, and no frame in the screenshots directory is
one of them or is compared against one.

What that means for a design change is worth being precise about, because the boundary
moved with spec 23.7.4, widened with 23.7.6, and only moved so far. Three surfaces are now
pictured and compared — the top bar, the status rail and one overlay card, under both
chromes, at 720 and 1440 CSS pixels — so a border lost or a label shifted two pixels
*inside one of those three* turns a run red. A change anywhere else still turns nothing red
and no artefact will tell you about it unless you open it and look.

**The complement is the part worth naming, because a reader will not derive it.** "Three
surfaces are compared" is a fact about a set nobody can see; what a person is holding in
`artifacts/e2e/screenshots/` is everything else. Nothing decides whether any of this is
right: the terminal well and the pane drawn in it, the bodies of all seven surfaces, the
file explorer, the tab strip, the keyboard hint bar, the notice rail, the inspector, the
permission sheet, and eighteen of the nineteen dialogs in the product. For those a frame
is the whole of the evidence and reading it is the whole of the check, which is what
`docs/MANUAL-TEST.md` §10e to §10q are still there for. The `README.txt` the launcher
drops beside the frames now names both halves rather than only the compared one.

**Three claims do go red for what the window looked like, and none of them uses a stored
frame.** This paragraph used to say that a surface changing colour turned no run red, and
spec 23.7.3 made that false on purpose. `tests/e2e/appearance.e2e.ts` now asserts, under
both chromes:

| Scenario | What it reads | What it compares against |
| --- | --- | --- |
| `an_overlay_draws_the_corner_its_token_specifies` | the computed `border-radius` of the palette's, Settings' and the keyboard reference's cards | `--radius-lg` as the same document resolves it, plus the `.overlay-surface` rule out of the CSSOM |
| `the_well_is_the_darkest_surface_the_window_paints` | the modal colour of the well, the top bar, the status rail, the page gutter and an open overlay card, out of one decoded screenshot | each other, by WCAG relative luminance from `ui/src/design/contrast.ts` |
| `no_text_in_the_chrome_renders_below_the_floor` | computed `font-size` on every element under `#root` that draws text of its own, with the workspace bare and with each of the three overlays open | 10.5px, `docs/DESIGN.md`'s floor |

These exist because the three files that already make those claims say in their own headers
that they cannot make them about pixels: `design/overlays.test.ts` is "a text scan over the
shipped sources and the stylesheet … never about pixels", `design/type-floor.test.ts` is
static because "jsdom performs no layout and resolves no `var()`", and `design/well.test.ts`
reads `base.css` as text because `vitest.config.ts` leaves CSS off. A real WebView resolves
`var()` in `getComputedStyle` and paints actual pixels, which is the whole of what these
three buy.

**What they are not is a baseline.** Each compares the running window against the design
system's own tokens — read off that same running document, not restated in the test — so a
deliberate change to a token moves the expectation with the product instead of turning the
suite red. Nothing is stored, nothing is compared between runs, and no frame in
`artifacts/e2e/screenshots/` takes part. All four negative controls were run rather than
reasoned about: `--radius-lg: 4` with the unit dropped (`the command palette draws 0px and
--radius-lg is 4`); an inline `borderRadius: 4` on one card (`the keyboard reference draws
4px and --radius-lg is 10px`, the other two still green); `well: "#FFFFFF"` in `themes.ts`
(the well scenario lists the top bar, the status rail and the page with both colours and
both luminances); and a `fontSize: 9` on the rail's directory slot
(`[data-testid="rail-shell"] at 9px`). Changing `--radius-lg` to a different *length* is
also recorded, and correctly leaves the suite green: every card followed the token to 4px.

**One scenario does compare two frames, and it is not a baseline.**
`tests/e2e/appearance.e2e.ts` pins the window, photographs one region of it twice a quarter
of a second apart, and requires the two to be identical with the colour threshold at 0
rather than at the module default — two frames from one window have no renderer generation
to blame a drift on. It goes red when the window failed to render the same thing twice; it
*cannot* go red because the window changed, since it stores nothing between runs and
compares nothing across them, and the frames it takes are held in memory and discarded.
Beside it, a second scenario switches the chrome through the Settings picker and requires
the same crop to come back different across more than nine tenths of its pixels, because a
comparison that can see nothing reports zero differing pixels just as happily as a
deterministic window does.

**What that scenario pins, and why each pin exists,** is `tests/e2e/visual.ts` — the module
a baseline suite would be built on, and the reason its facts are written down is that not
one of them is guessable from the outside:

- **The crop is taken here, not by the driver.** `element.saveScreenshot()` cannot be used
  against this plugin: `take_element_screenshot` scrolls the element into view, evaluates a
  script that returns its bounding rect, throws the rect away and returns the whole webview
  (`tauri-plugin-wdio-webdriver-1.3.0`, `src/platform/macos.rs`). A per-element baseline
  taken that way is silently a full-window one, and it looks right until something else on
  screen moves. `capture()` reads the rect itself and crops with `image.ts`, and checks at
  every capture that the frame is the viewport at the device pixel ratio — the assumption
  every rect in `image.ts` rests on.
- **The width knob is physical pixels and the layout is CSS pixels.** The plugin's
  `set_window_rect` calls `set_size(PhysicalSize::new(…))`, so on a 2x display
  `setWindowRect(null, null, 1440, 900)` produces a **720**-CSS-pixel viewport — `minWidth`
  from `tauri.conf.json`, which is the narrow layout, under a baseline whose name says 1440.
  `setCssWidth()` multiplies by the page's own `devicePixelRatio` and then reads
  `window.innerWidth` back rather than trusting the call.
- **The chrome is chosen through the picker**, not by writing the store, because what a
  baseline rests on is that this chrome is what the application *paints*. "Follow the system
  light/dark setting" is asserted **off** rather than switched off: while it is on, the two
  chrome buttons are `disabled`, so pressing one does nothing and the chrome would still be
  coming from the machine's own appearance setting.
- **Nothing else may be on screen.** The notice rail sits between the top bar and the
  surface area and moves everything below it, so `capture()` refuses while it holds a row
  and names the row rather than photographing it. Proved rather than claimed: the scenario
  sends a real OSC 52 from a real `printf` in a real pane, which raises a real clipboard
  question, and requires the capture to refuse, to name it, and then to succeed once it has
  been denied.
- **Position is pinned, not alphabetical.** `wdio.conf.ts` carries a `FIRST` list beside
  `RESTART_THE_APP`. `failure-modes.e2e.ts` deliberately ends with a pane whose shell was
  killed, and the rail carries whatever a run has raised, so a frame taken after the other
  specs is a picture of the suite rather than of Tervin.

**One thing the harness found, what it cost, and what is done about it now.** On the
window this suite drives, `document.timeline.currentTime` does not advance — measured at
86 twice, four and a half seconds apart — and every CSS transition on the shell's buttons
sits at `playState: "running"`, `startTime: null`, `currentTime: 0` indefinitely. WebKit
suspends the document timeline for a webview it treats as not visible, and this window
runs behind the terminal that launched it. Three consequences, all of them now handled,
and the second was found by the pictures rather than by reasoning.

- **Stillness cannot be read off `playState`.** `capture` reads the animations' positions
  twice and calls the crop still when nothing moved between the readings.
- **A frozen transition sits at the value it started from, not the one it settles on** —
  and that had already been approved into the six pictures spec 23.7.4 committed. Every
  `.btn` in both bands was stored with a **black** border where `--tervin-line` belongs
  (`#DCD6C9` in Paper, sampled out of the committed PNG), and the overlay card was stored
  over a scrim that had not faded in, so it did not read as floating over anything. Adding
  a second width is what exposed it: widening past `NARROW` mounts the bar's `Search`
  button, and the picture showed it drawn in the faded colour a fade *begins* at. So
  `settleAnimations` now seeks every animation on the page to its end before the shutter —
  the value a live window reaches in 120ms, `--motion-fast` — and all twelve pictures were
  retaken. An animation that refuses to finish is a failure, because `finish()` throws only
  on one with no end and nothing in this interface may loop.
- **The window repaints lazily, and a resize is what makes that visible.** After a
  `set_window_rect` the first frame is intermittently the text as it was rasterised for the
  old layer size — a few thousand glyph-edge pixels across every control, in about one run
  in three, never in the same place twice, with nothing animating for `waitUntilStill` to
  see. `capture` now takes the frame more than once and answers only when two a settle
  apart are identical. The same lateness reaches the shell's own state: `App` moves
  `narrow` inside a `resize` listener, and a single `set_window_rect` produced a stale
  reading about one run in four in both directions, so `visual.e2e.ts` waits for the
  arrangement rather than pausing for it.

**Nobody has yet compared a frame taken with the window in front against one taken with it
behind**, so whether the twelve committed baselines are the same pictures a person sees is
still an open question. They are now at least at the end of their transitions rather than
at the start of them, which is where a person's window would be.

The *primitive* underneath is `tests/e2e/image.ts`, which decodes PNG bytes to RGBA, crops a
region in device pixels, and reports how many pixels two frames differ in, with an
ignore-list and two defaults that carry their reasoning — a colour threshold sized to
subpixel text antialiasing and measured to admit five units per channel out of 255, and a
differing-pixel budget of zero, because a budget loose enough to absorb noise nobody has
named is also loose enough to hide a radius token moving. `tests/e2e/image.test.ts` asserts
all of it against real PNG bytes, including one PNG built from `node:zlib` rather than by
the encoder under test. It knows nothing about baselines, conditions or where a picture lives;
everything in it is a function of two buffers.

**The stored pictures, and what each of them is allowed to claim.** There are twelve —
`tests/e2e/baselines/<chrome>/<name>@<width>.png` — and `tests/e2e/visual.e2e.ts` requires
each to match on every run. The claim they make is a different kind from the three above,
and the difference is worth stating rather than blurring: a measured claim says *the
interface obeys its own rule*, and a stored picture says *the interface looks like it did
when somebody last approved it*. That is weaker, because it inherits whatever was wrong
with the window on the day it was taken, and stronger, because it notices what nobody
thought to write a rule about — a control that moved four pixels, a fill one level off, a
shadow that stopped being drawn.

| Baseline | What it is | Why it is stored |
| --- | --- | --- |
| `top-bar@720`, `top-bar@1440` | zone 1, full width | the band above every surface: a rule that stopped being drawn or a control that lost its outline lands here whichever surface you were on |
| `status-rail@720`, `status-rail@1440` | zone 5, full width | the same, below |
| `key-reference@720`, `key-reference@1440` | one overlay card with a 60px margin | `--shadow-overlay` is drawn *outside* the border box, so a card that stopped lifting off the page matches an unpadded crop of itself exactly. `design/overlays.test.ts` says in its own header it cannot make this claim, being "a text scan … never about pixels" |

Three surfaces, two widths, two chromes, and deliberately no more: every baseline is a
picture somebody has to look at when it changes, and a suite of thirty is one whose diffs
are approved by reflex — which is the failure §23.7 names and is worse than having none.

**The two widths are 720 and 1440, one on each side of `NARROW`.** That is the 860 in
`ui/src/App.tsx` below which every two-column surface drops its supporting column and the
top bar drops its second route to the palette; 720 is `minWidth` in `tauri.conf.json` and
1440 is the `width` the window opens at. They are two *arrangements* of the shell rather
than two sizes of one, which is the whole argument for the second six pictures — a third
picture between 860 and 1440 would be the same arrangement at another size, and a stored
frame is worst at saying anything about that.

Where the threshold *is* is a claim no picture can make: both baselines would keep matching
if `NARROW` moved anywhere in the 140 pixels between them.
`the_shell_collapses_at_the_width_App_declares_and_not_at_the_pixel_below_it` asserts it
against the rendered window — at 859 the bar has no `Search` button and Review draws a
`Repository` control to bring its collapsed column back, at 860 the opposite — which
`ui/src/app.density.dom.test.tsx` declares and cannot render. Dragging `NARROW` to 900
turns exactly that scenario red and nothing else, which was run rather than reasoned about.
It does not check the waiting chip's collapse, and that is deliberate: producing a Thread
in `waiting_for_permission` would put a chip in the bar for every scenario after it,
including the twelve pictures.

**2560, the third width the design pass names, is not stored, and the reason changed once
it was measured.** It was expected to be impossible: a window cannot be wider than the
display, and this machine's is 1728 CSS pixels. It is not impossible — `set_window_rect`
grants the viewport, the window hangs off the screen, and the frame comes back whole
because it is a `WKWebView` snapshot rather than a capture of the display. So six pictures
were taken at 2560, looked at, and deleted. Both bands there are the 1440 arrangement with
a wider gap; nothing branches above `NARROW`, nothing stretches or bands, and the one
overlay card is `min(720px, 96vw)` and therefore the same 720 pixels. **No run has ever
compared a frame at 2560**, and the claim this lane makes about how Tervin looks there is
none. The width is still asked for on every run and the answer read back and printed with
the display, so the day a machine does refuse the size it says so rather than filing a
frame under a width nobody got — and `verifyAgainstBaseline` refuses any width that is not
one of the two, before comparing *or* storing.

**Two of the twelve were pictures of a defect, it was written down rather than approved,
and it is now fixed.** `top-bar@720` under both chromes used to show the nav's `History`
label drawn underneath the agent profile button. Nothing had caught it:
`ui/src/app.density.dom.test.tsx` checks what zone 2 *declares* and says in its own header
that jsdom "cannot tell you that two boxes overlap", and `ui/src/design/columns.test.ts`
measures the bar's rigid content in the real face and concluded it fits, which it did until
an agent profile was registered. So the scenario asserted the overlap **in the direction it
failed** — the same thing `columns.test.ts` does with the other 720 failure spec 20.14 left
— and said that fixing it would change both 720 top bars, which would then have to move in
the same commit.

That is what happened, and not deliberately: d0896d8 collapsed the surfaces nav to a single
button below `NARROW` because seven labels do not fit 720px, and 274.92px of labels stopped
being drawn there. There is no `History` at that width to be drawn under anything.
`the_top_bar_draws_no_control_over_another_at_either_stored_width` now makes the plain
claim, and it still goes red the moment the bar overlaps itself again at either width.

Both 720 top bars moved with it — and so did both 1440 ones, which is the part nobody
predicted: the same commit added the Debug and Tasks labels, and the scenario that would
have caught that had been failing since d0896d8 for an unrelated reason. `goToSurface` in
`visual.e2e.ts` waited on the wide nav's `aria-current` item, which does not exist in the
collapsed arrangement, so every scenario that changed surface at 720 timed out before it
compared anything. A picture nothing compares is not a baseline.

**The four keyboard-reference pictures moved for the same reason and it took measuring to
say so.** All that differs in them is the scrollbar thumb: 602 pixels at 720 and 642 at
1440, at the right edge, and shorter than the committed one. Nothing about the card
changed — the list inside it got longer. `ui/src/lib/keymap.ts` held 45 bindings when
these were taken and holds 49 now: `surface.debug` and `surface.tasks` from d0896d8,
`unicode.picker` from 3b94b1c, and `explorer.toggle`. Nine per cent more rows, and a thumb
nine per cent shorter, which is the arithmetic that turns "a picture changed" into a
reason.

**Both rules §23.7 calls non-negotiable are data with a reason per entry, and both were
measured rather than picked.** The comparison threshold is `BASELINE_COLOUR_THRESHOLD`,
and it is **zero** — not `image.ts`'s 0.02, which is sized for a renderer generation
changing under the same string and cannot separate `#171918` from `#181A19`, two surface
tokens `themes.ts` holds one unit apart. Zero is affordable because it was checked: with
the conditions pinned, a fresh application process reproduces all twelve committed frames
with `0 of N comparable pixels differ`. The ignore-list is `IGNORED_REGIONS`, and it holds
**exactly one entry**, which is a measurement in both directions. Two were expected when it
was written and neither survived being looked for: there is no clock in the status rail,
and both cards that open with a focused field photographed with no caret in the frame at
all. The second of those was recorded as *unknown* rather than absent — "nobody has
photographed this window while it held key focus, so whether a caret appears there is
unknown" — and that is the one that resolved. On a window holding key focus the keyboard
reference's filter draws a blinking caret **and** a `:focus-visible` ring; on one that does
not, WebKit paints neither. Which of the two a run gets is a fact about the developer's
desktop, and the harness does not manage it — `pinWindow` turns the driver's per-command
focus recovery off.

So that field is the entry, grown by the four pixels an outline is painted outside the box
`getBoundingClientRect` reports, with the cost stated in the entry itself: no committed
picture says anything about that field. `Close` beside it is still compared, which is why
the entry names the field rather than the header row. The caret is also the case that
forced `capture`'s stillness check to honour the list — the check's own error text used to
say the first entry would have to be taught to it, and it was right: a caret blinks, so no
number of settle frames makes two agree, and the card had stopped being photographable on
an active window altogether.

The scenario `the_ignore_list_covers_every_region_that_moves_between_two_frames_of_one_window`
is what established all of it, at both stored widths — the list is per surface rather than
per width, so a region that only moves in the collapsed shell would otherwise be missing
from the list every 720 picture is compared under — and it is what will find the next
region that moves. The top bar and the status rail are still `0 of N` with nothing ignored.

**A baseline carries the conditions it was taken under, and a run that does not match them
refuses to compare.** Each PNG has a `.json` beside it recording the chrome, the CSS
viewport, the scale factor and the macOS version. The frame is a `WKWebView` snapshot at
the display's backing scale — 2880x1800 for a 1440x900 window here — so a 1x display
photographs the same interface differently, and text rasterisation moves with a macOS major
release. A mismatch fails with the condition named and **writes no diff**, because a red
run that says "everything changed" about a machine is one people learn to skip. macOS is
compared at major-version granularity only, which is a judgement and is labelled as one:
nobody here has compared a frame across two patch releases. A refusal is a failure and
never a skip — it lands in `logs/scenarios.log` like any other red scenario. It is also
the answer a GitHub runner is most likely to get, which is what **In CI, and what nobody
has watched yet** below is about.

**Regenerating a baseline is `pnpm e2e:baseline`, and it will not work blind.**
A run that goes red leaves the diff, both frames, and a record of the conditions its frame
was taken under in `artifacts/e2e/visual/`. That command reads the directory and does
nothing else — it opens no window and takes no picture, which is why it is the one e2e
script that does not build first.

```sh
pnpm e2e                                        # red, and leaves the diff
pnpm e2e:baseline                               # prints every diff; accepts nothing; exits 2
pnpm e2e:baseline -- paper--key-reference@1440  # accepts that one surface
pnpm e2e                                        # green, against the picture now committed
```

Every rule in it is a refusal, and each is one §23.7 asks for.

- **It prints the diff first.** Each pending difference is listed with the diff's path,
  how many of that picture's pixels are marked, and the box they fall in — before
  anything is accepted, on the accepting run as much as on the listing one. The count is
  taken out of the diff image rather than from a number the run recorded, so the figure
  printed and the picture you are sent to open cannot disagree.
- **The surface has to be named, exactly as printed.** Several may be named at once;
  there is no `--all`, `--yes` or `--force`, and naming a surface with nothing pending is
  an error rather than a quiet no-op. One bad name accepts nothing at all, so a mistyped
  command never leaves half a tree.
- **With nothing pending it exits 1.** That state means the last run matched every
  committed picture, and regenerating from it would overwrite a baseline nobody had a
  reason to touch.
- **The picture and its conditions are copied together.** The `.json` a red run writes
  beside the frame is exactly the shape a baseline's sidecar has, so accepting is two file
  copies and an accepted baseline can never carry the conditions of the one it replaced —
  which matters most when a surface has *moved*, because the picture alone says nothing
  about that.
- **A surface that changed size is offered too, with both frames instead of a diff.**
  There is no per-pixel comparison of two frames that are not the same size, so a red run
  writes no diff for one. Offering only what has a diff would make the most visible kind
  of change the one this command silently cannot see, and send somebody to the blunter
  instrument for exactly the change most worth looking at. It prints both sizes and both
  paths, and the surface still has to be named.
- **A frame measured against a picture from another display is refused, not accepted.**
  A diff produced under conditions the baseline was not taken under is a report about the
  machine, not about the app. A run cannot normally produce one — `refuseUnlessComparable`
  fails before comparing and writes nothing — so the case this catches is an artefact
  directory that came from somewhere else, a CI failure bundle downloaded and accepted
  locally being the obvious one. Accepting that would commit a runner's display as what
  Tervin looks like, and it would look entirely plausible in review.

What it cannot do is make anybody look. It makes the diff exist, name the surface and the
chrome, and be the thing whose name you have to type. That is the whole of the claim.

`TERVIN_E2E_UPDATE_BASELINES=1 pnpm e2e:spec -- tests/e2e/visual.e2e.ts` still exists and
is no longer the ordinary route: it rewrites every baseline the run reaches, needs the
application, and goes red on purpose to report that it verified nothing. What is left for
it is the two jobs `e2e:baseline` cannot do because neither leaves a diff — capturing a
surface that has no committed picture at all, and moving a baseline to a machine whose
conditions the stored one refuses. `tests/e2e/baselines/README.md` documents both and sits
where the pictures are.

`tests/e2e/baseline-accept.test.ts` runs the command as a process against real PNGs in a
temporary directory, with the pending differences written by `verifyAgainstBaseline`
itself rather than by a fixture imitating it — so the two halves agree on the filenames and
the sidecar's shape or the tests go red. **The loop itself was run against the
application.** With `--radius-lg` changed from 10px to 4px, the visual lane went red on
`key-reference` under both chromes (`28604 of 2620800` marked in Paper, `9159` in
Graphite, the diff marking the four corner arcs and the shadow's edges); `pnpm e2e:baseline`
printed both diffs with those same two counts and exited 2 having written nothing; naming
both surfaces accepted them; and the next run reported `0 of 2620800 comparable pixels
differ` for each. The token was then reverted and every committed file restored and
checksum-verified against what it was before. The same control was run again after 23.7.6
took the lane to twelve pictures: `--radius-lg` at 4px turns all four `key-reference`
pictures red — both chromes at both widths, `25454` and `23018` marked in Paper, `8127` and
`9149` in Graphite — and leaves the top bar and the status rail green at both widths. The
diff marks the corner arc and the shadow's arc, which is what a radius change looks like.

**What no committed picture may contain: a pane.** A terminal draws the developer's own
`user@host` prompt and the run's temporary profile path, which is non-deterministic and is
a person's identity in a repository. `NEVER_IN_A_BASELINE` refuses any crop that overlaps
one, geometrically rather than by reasoning about which pixels are visible — an opaque
card hides a pane everywhere except its rounded corners and its shadow margin, and a check
that decided for itself when that was safe would be deciding when somebody's shell may be
photographed. It cost one thing and caught two. The overlay's picture is taken over the
Plan surface rather than a workspace; and the command palette, which was the obvious third
baseline, is not one — its `Open a different project` row draws the project's directory as
a hint, which under this harness is a fresh `mkdtemp`. The first capture of it showed
`/var/folders/vm/844606fx…`, which is what took it off the list.

**What all of this closed on `docs/MANUAL-TEST.md` is no box at all, and that is the
finding rather than an omission.** Thirteen sections of that page — §10e to §10q, ninety-
seven boxes — were written by the design pass in the form *"these are the boxes until spec
22's baselines exist"*. The baselines exist. **Not one of those ninety-seven is now
ticked**, because on that page a tick means the desktop suite covers the item and the
person need not do it, and every one of them asks for a judgement no assertion in this lane
makes: whether a ring is legible, whether a card reads as floating, whether a label at the
type floor reads as a heading. A stored picture answers a narrower question — *has this
changed since somebody approved it* — and a measured scenario answers a different one
entirely: *does the window obey the token*. Neither is the question a box asks. What did
change is that each of those thirteen sections now says which of its claims the lane
reached and where the boundary fell, so a reader does not have to hold both documents open
to work out that "spec 22 owns this" has stopped being an answer.

Two of those boundaries are structural rather than incidental, and are worth reading
before assuming a future slice can close them from here. §10i is every claim about the
terminal's own surfaces, and `NEVER_IN_A_BASELINE` refuses any crop that overlaps a pane —
so no picture in this lane can ever be of one, for the reason in the paragraph above. §10j
and §10k are the agent and Review surfaces, and both visual specs run *first* by name in
`wdio.conf.ts`, before anything in the run has produced a Thread; a picture of the Deck or
of a permission card would need a state that, once created, is in the window for every
scenario after it.

One number in §10g was measured rather than left as an argument, out of the committed
files rather than from a running window: at scale factor 2, `top-bar@1440.png` is 88 device
pixels tall and `status-rail@1440.png` is 52, which is 44 and 26 CSS pixels — the two
heights Paper Chrome's brief names, at both stored widths under both chromes. That is a
measurement of what was approved, not an assertion the suite makes: nothing goes red for
the number, only for it changing.

Read `artifacts/e2e/screenshots/` as photographs of a run: they prove a window opened and
show what was in it, and nothing in *that* directory says whether it was right. The
pictures that do are in `tests/e2e/baselines/`.

The directory says as much for itself. `tests/e2e/screenshots.ts` writes the `README.txt`
the launcher drops beside the frames — after the sweep that empties them, so it describes
this run rather than being deleted along with the last one — because the person most
likely to mistake a folder of pictures for a visual suite is the one running `ls` in it
rather than the one reading this. `tests/e2e/screenshots.test.ts` holds both the wording
and the wiring: remove the call from `wdio.conf.ts` and it goes red.

**In CI, and what nobody has watched yet.**
`.github/workflows/ci.yml` has a `desktop-e2e` job on `macos-14` that runs `pnpm e2e`.
**No run of it has been read.** It was written, and the guards below were exercised
locally, but nobody has yet seen a GitHub-hosted runner open this window — so this
document does not claim the desktop lane is covered in CI, and until someone reads a
run you should treat it the way it has always been treated: it runs on macOS, on
request, or it does not run.

What is known is only that the usual obstacle does not apply. macOS ships no WKWebView
driver, so `tauri-driver` cannot work here at all; the suite instead drives a WebDriver
server compiled into the app, which needs no driver process and no display server of
its own. Whether a runner gives that process a session in which a window can be created
and painted is a different question, and not one this project can answer by reasoning
about it. The job's comment says what to do with either answer, and *neither* answer is
`continue-on-error`: a green job that opened no window is worse than no job.

**The visual half is narrower still, and what a runner reports there is a refusal rather
than a regression.** The twelve committed pictures carry the display they were taken on —
scale factor 2, a 1440x900 or 720x900 CSS viewport, macOS 26 — and `refuseUnlessComparable`
compares a frame to a picture only when all of that matches. Nobody has checked what a
`macos-14` runner reports for any of it, so the likeliest first outcome is a red scenario
naming the condition that differed, with no diff written. That is the designed answer, and
it is why nothing here grew a second job, a matrix or a CI-only script for the visual lane:
the alternative is a lane that reports "everything changed" about a display, which is the
red people learn to skip, and a lane that skipped itself instead would be the false green
this whole job exists to refuse. So the comparison runs where the baselines were captured —
today that is a developer's machine — and **the visual lane is not claimed in CI**. What to
do if a runner turns out to match is a decision rather than a follow-up: a second machine's
pictures mean a second set of baselines and a rule saying which of them is authoritative,
and nothing here has decided that.

Two guards, because the failure being designed against is a job that reports success
having tested nothing.

- **A run that executed no scenario fails.** WebdriverIO exits 0 when every suite skips
  itself, or when no spec matches the filter it was given. `onComplete` in
  `wdio.conf.ts` reads the scenario ledger and throws when it is empty, which
  `@wdio/cli` scores as exit 1. Not CI-only: a run that executed nothing proves nothing
  anywhere. The control, worth repeating after touching it — force `usablePython()` in
  `permission-gate.e2e.ts` to return `null` and run that spec alone. With the guard the
  run prints the reason and exits 1; with the throw removed the identical run reports
  `Spec Files: 1 passed` and exits 0, which is the false green in question.
- **A runner without a working `python3` fails before the build.** The permission-gate
  scenario skips itself with a printed reason when it cannot run the ACP agent, which
  is right on a contributor's machine and unacceptable in CI: the rest of the suite
  would still be green and Tervin's central claim would not have been exercised. The
  step runs `python3 -c 'import json, shlex, sys'` rather than `command -v python3`,
  because macOS ships a `/usr/bin/python3` stub that answers `command -v` and then only
  asks for the Command Line Tools.

On failure the job prints the app's own two streams into the job log — the failure it
exists to find first is one line in `app-stderr.log` — and uploads the whole of
`artifacts/e2e/` as `desktop-e2e-artifacts`. That directory is the parent of `visual/`,
so a surface that did not match the picture committed for it brings its diff, both frames
and its conditions record along with the screenshots. One path rather than two: naming the
child as well would upload each of those four files twice for no reader's benefit. The
step that prints also lists `artifacts/e2e/visual/` and reads the `.json` beside every
differing frame, for the reason it tails the app's log — the picture is worth a download,
and *which* surface differed and on what machine is a filename and two hundred bytes.
`tests/e2e/ci-artefacts.test.ts` holds both halves against the paths `visual.ts` actually
writes to, so narrowing the upload to `screenshots/` goes red there rather than on the day
somebody needs the diff.

The negative control for the screenshot half: rename one `data-testid` in a spec, and the
run goes red with `settings-terminal-font--…--failed.png` in `screenshots/`, showing the
panel open and the element the selector missed. That control was run locally and not
through the job. It covers the case where the window is still there; when the app itself
has gone the upload carries a `--no-frame.txt` for the failing scenario instead of a
picture, which is the honest artefact and not the same evidence.

**The control for the diff half was run too, against the workflow's own script.** A 20x20
square painted into `tests/e2e/baselines/paper/status-rail@1440.png` turned the lane red
with `394 of 149760 comparable pixels differ (0 ignored), all inside a 20x20 box at (10,
10) of the crop` — 394 of the 400 painted, and pixelmatch not counting pixels it
classifies as anti-aliasing is the likeliest reason for the six, which was not chased
down — and left the diff, both frames and the conditions record in `artifacts/e2e/visual/`.
The `run:` block of the failure step, lifted out of `ci.yml` and executed against that
tree, printed the four filenames and the record; the upload's path lists that `.diff.png`
beside the seven screenshots the run took. The empty branch was exercised as well, with
the directory first emptied and then removed: it says nothing is there, does not call that
a green visual lane, and exits 0 under `bash -e` so the rest of the step still prints.
Then the baseline was restored and all twelve checksum-verified against what they were
before, and the lane re-run green. **What was not done is a run of the job.**

**There is no `e2e:ci` script**, and `pnpm e2e:headless` does not exist either. The job
runs `pnpm e2e`; the guard that makes a hollow run red lives in the harness and holds on
every machine, so a CI-only script would be an alias for one that already exists. Lane 2
is in the same position for the same reason: the application mounted in jsdom runs
inside `pnpm exec vitest run`, which the ubuntu `ui` job already runs, and a second name
covering a hand-listed subset would quietly stop covering files added after it.

**Adding selectors.** E2E finds controls by `data-testid`, lowercase kebab case, named
for intent rather than markup — `save-settings-button`, not `btn-primary-2`. Add one to
the control in `ui/src` when a scenario needs it, and only then; they are not decoration.
Never select by CSS class, visible text, or position, and never click coordinates.

**Calling IPC directly** is right only when the claim is about state the interface does
not show — the project root the app resolved before the first frame is one, and adding
a control to display it so a test could read it would be adding a control for a test.
`project-fixture.e2e.ts` does it through `window.__TAURI_INTERNALS__.invoke`, which is
the same call `ui/src/lib/api.ts` makes underneath rather than a back door. Anything a
user can see should be asserted the way a user sees it.

**Debugging a report.** In Claude Code, `/debug-tauri <symptom>` runs the loop
deliberately: classify the layer, reproduce with the narrowest spec, read the screenshot
and logs, state a root cause before editing, fix, rerun, and keep the scenario as a
regression test. See `.claude/skills/debug-tauri/SKILL.md`.

### One failure nobody has explained

`settings.chrome.dom.test.tsx`'s
`draws_the_same_elements_in_paper_as_in_graphite_on_every_section` failed once, on a full
`pnpm exec vitest run` on 2026-08-18, and has not been seen again. It is recorded here
rather than left in a terminal that has since scrolled, and it is **not** claimed fixed —
nothing was changed in response to it.

What was tried: three further full-suite runs, two of them with `cargo test --workspace`
running at the same time, and eight runs of the file on its own against twelve busy
cores. All eleven were green. The failing run's assertion message was not captured, so
which of the sections differed is not known.

Why it is plausible rather than mysterious, for whoever sees it next. The test renders
the whole panel twice — Paper, then Graphite — and compares the two element shapes
section by section. The two renderings happen at different times, and each is settled
only on the word "Reading" leaving the dialog. Anything asynchronous that lands *after*
that word clears, and lands in one pass but not the other, is a difference the comparison
would report as a theme branch. That is a theory and not a diagnosis: it was not
confirmed, and the fix it suggests was not made, because correcting a test to match an
unreproduced theory is how a real defect gets papered over.

If it fails for you, keep the output. The assertion names the section, which is the one
thing that would turn this paragraph into a bug report.

---

## 3. Running it, which is the part that matters

### Development build, with hot reload

```sh
pnpm app
```

Vite serves the UI and Tauri opens a window against it. UI edits reload without restarting
the shell in your panes. This is the mode to use for poking at things.

### Release build

```sh
pnpm app:build
```

Verified: finishes in about a minute warm, and produces `target/release/tervin` plus
`target/release/bundle/macos/Tervin.app`. Run the binary directly, or open the `.app`.

To skip the DMG and just get a runnable app:

```sh
pnpm exec tauri build --bundles app --no-bundle
```

**On Gatekeeper:** a build you made yourself is not quarantined and opens without any
dialog. A `.dmg` downloaded through a browser *is* quarantined, because macOS applies
`com.apple.quarantine` in the downloading application, not in the kernel.

That last detail is the whole reason Tervin is not signed and will not be. Quarantine comes
from the downloader, so `curl`, the installer script, and `npm` never set it: they set only
`com.apple.provenance`, which Gatekeeper does not act on. Verified with `xattr` on real
downloads through each route. So the routes Tervin recommends already open without a dialog,
and a $99/year Apple Developer ID would buy a better experience for exactly one route, the
browser-downloaded `.dmg`, which is the route the README names as the worst one. Signing is
listed in [COMPETITIVE-SPEC.md](COMPETITIVE-SPEC.md) §5 among the things to refuse to build.

Verify a download yourself, which is the actual security boundary:

```sh
shasum -a 256 -c SHA256SUMS.txt
```

---

## 4. The manual checklist

Each item says what to do and what correct looks like, so a wrong result is unambiguous.

This section used to open with "nothing here is covered by the automated suite", and that
is no longer true. Eleven of these boxes are now driven against the real window by
`pnpm e2e`, and they are marked `[x]` with the spec that covers them. **Everything else
still needs you**, and each of those says why it is still yours rather than leaving you to
guess — usually a real Claude account, a real remote host, or a judgement about what is on
screen. Where a whole subsection has one reason, it is stated once under the heading.

What the desktop lane covers here:

| Spec | Boxes |
| --- | --- |
| `terminal-pane.e2e.ts` | a clean shell, and the first character of what you type |
| `pickers.e2e.ts` | §4.5, all three pickers: Enter fills the pane and does not run |
| `persistence.e2e.ts` | §4.2 across a relaunch; §4.3 layout, directory and the restored line; a quit with a daemon holding one pane and not another |
| `reattach.e2e.ts` | a `SIGKILL`'d window, a daemon that kept the pane, and the line drawn under it |
| `failure-modes.e2e.ts` | §4.8's two causable cases: a missing agent binary, a `kill -9`'d shell |
| `permission-gate.e2e.ts` | §4.4's central claim, for an ACP agent |
| `project-fixture.e2e.ts` | the workspace a run drives, asserted before anything else runs |

### 4.1 The terminal is a real terminal

*Manual throughout: every box here is a picture — a redraw, an alignment, a prompt
framework's glyphs. `crates/terminal-core` drives real `vim`, `less` and `zsh` through
real PTYs and asserts on the bytes, which is the half a machine can judge; whether the
result looks right on screen is the half it cannot.*

- [ ] `vim`, then edit and `:q`. Cursor, colours and redraw all correct.
- [ ] `htop` or `top`. Full-screen redraw is smooth and resizing the pane reflows it.
- [ ] `less /usr/share/dict/words`, scroll with the keyboard and the mouse wheel.
- [ ] `yes | head -c 20000000` then Ctrl-C. Large output does not lock the window, and the
      interrupt is honoured.
- [ ] A prompt with glyphs (powerlevel10k, starship). No boxes or gaps.
- [ ] `printf 'héllo 日本語 🎉\n'`. Wide characters and emoji align correctly.

### 4.2 Blocks

- [x] Run `ls`. A Block appears with exit 0. *(automated: every scenario that types into a
      pane asserts the Block carries the exact command and its exit code.)*
- [ ] Run `false`. It appears as failed. *Manual: the suite asserts exit 0 on commands it
      expects to succeed; nothing yet runs a failing one and reads the row.*
- [ ] Run `cargo test` in a Rust project. Test counts are parsed and shown. *Manual: the
      parser has its own tests in `block-engine`; that the count reaches the row is not
      driven from the lane.*
- [ ] Run something that prints an error with a file and line. The path is clickable.
      *Manual: clicking it opens an editor, which is another application.*
- [ ] Bookmark a Block, then find it again in History. *Manual: unwritten rather than
      unwritable — both sides cross IPC.*
- [ ] Search History for a command from an hour ago. *Manual: as above, and the interesting
      case is a corpus older than one run.*
- [ ] `ssh` to a real host with no hook, accept the install, run `ls`, and check the Block
      carries **that host** and that History filters to it. Then `docker run -it alpine sh`
      and check the pane says why Blocks are unavailable and names the command it saw.
      *Manual, and **not yet done by anyone**. Both halves are automated separately — see §2
      — but nothing in this repository reaches a host that is not this machine, or starts a
      container: the ssh half runs against a throwaway `sshd` on loopback.
      `MANUAL-TEST.md` §2 carries the full sequence, including the answers that have to be
      remembered and the uninstall that is shown rather than run.*
- [x] **Then quit and relaunch.** The Blocks are still there. This is the one that proves
      persistence rather than in-memory state. *(automated: `persistence.e2e.ts` stops the
      process, starts another against the same profile, and asserts the same Block row —
      same id, same exit code — is there. It stops the app with `SIGTERM`, so ⌘Q's own
      flush-on-close path is still yours.)*

### 4.3 Session restore

- [ ] Split into three panes, `cd` somewhere different in each, quit, relaunch. *Partly
      automated: one pane, not three. Splitting is what makes this worth doing by hand.
      The defect that used to sit under it — opening a pane restarted the shells already
      open — is fixed and covered by `app.panemove.dom.test.tsx`; `MANUAL-TEST.md` says
      what was and was not re-verified.*
- [x] Layout, directories and recent output all return. *(automated: the pane comes back in
      the directory it was left in — asserted from a command's own `cwd`, not a label —
      with the output that was above it.)*
- [x] Each pane shows *"restored from your last session; nothing above is running"* — unless
      a daemon handed that pane's session back, in which case it says the session above it
      is still running. If neither line is there, that is a bug: a restored screen must
      never look live. *(automated, both ways, in one restore; and the negative control is
      documented: swapping the two lines in `TerminalPane.tsx` turns three scenarios of
      `persistence.e2e.ts` red.)*
- [x] With a daemon running, a pane it still holds comes back **live** and the rest come
      back replayed, in the same restore. *(automated twice: `reattach.e2e.ts` for a window
      killed outright, `persistence.e2e.ts` for a clean stop with one pane the daemon held
      and one whose shell had already ended. Neither can quit from the menu, so the ⌘Q
      version of this and everything about a daemon failing are `MANUAL-TEST.md` §10d.)*
- [x] With **no** daemon — the default, because Tervin never starts one — nothing changes
      about any of the above. *(automated: `persistence.e2e.ts` runs both restarts in one
      file, and its first one is a window that owned its own pseudo-terminals. The two
      lines are asserted mutually exclusive per pane in the daemon restart, where both
      appear; the no-daemon restart asserts only that the old line is there, which is the
      whole of what that window can say.)*
- [ ] Settings, turn restore off. It says it deleted what was saved. Relaunch gives one
      empty pane. *Manual: unwritten. The scenario would have to leave the setting off for
      whatever ran next, and the lane shares one application.*

### 4.4 Agents, and the honesty claims

*Manual unless marked: needs a real Claude account. The gate itself does not — see the
`permission-gate.e2e.ts` entry below and §2's description of it.*

- [ ] Agents surface, pick Claude Code, send a prompt. Events stream into the Thread.
- [ ] The capability strip states whether Tervin can gate the session. Read it. It should say
      Tervin only ever adds a refusal and never approves on the runtime's behalf.
- [x] Ask the agent to run something a Tervin Rule forbids. **It should be stopped before it
      runs**, not after. This is the central claim of the whole product. *(automated for an
      ACP agent: `permission-gate.e2e.ts` asserts the directory it asked to delete is still
      on disk and no Block exists. Claude Code decides its own permissions through a
      `PreToolUse` hook, which is a different mechanism — that route is covered only by
      `TERVIN_LIVE_CLAUDE=1` and by doing it here.)*
- [ ] A command the agent runs appears as a Block, marked `agent`.
- [ ] With Claude Code, that Block shows **no exit code**, and says *"no exit status
      reported"*. That is correct: Claude Code reports success or failure and never a status,
      so a number there would be invented.
- [ ] **Open a pane and type `claude` yourself.** A Thread appears, titled after your first
      prompt. It has no composer, and explains that Tervin cannot drive a session it did not
      start. Type in the pane instead.
- [ ] History, Prompts. Your pane-typed prompt is searchable.

### 4.4b Instructions this project already carries

- [ ] Settings, Agents. The top block lists any `AGENTS.md`, `CLAUDE.md`, Cursor or Copilot
      instructions in the project, with the directory each governs and its size.
- [ ] Switch *Reading as* between Claude Code and Codex. **`CLAUDE.md` changes from "in
      force" to "not read".** That is the whole point of the panel: the file did not move,
      the runtime did.
- [ ] Hover "in force". It states how that is known, naming the version it was verified
      against, rather than simply asserting it.
- [ ] Pick *A local model*. Everything becomes "Tervin can pass in", because a
      conversational endpoint reads no files. Nothing says "in force", because Tervin has
      not passed anything in yet.
- [ ] In a project with no instruction files, it says so plainly and suggests `AGENTS.md`
      rather than showing an empty box.

### 4.5 The pickers

- [x] ⌘J after visiting a few directories. *(automated: a directory the pane was actually in
      is offered and taken.)* Ranked by how often and how recently — *the ranking itself is
      manual, and it takes a history longer than one run to judge.*
- [x] ⌘R. Every command you have run. *(automated.)* One that failed last time is flagged —
      *manual: the suite runs commands that succeed.*
- [x] ⇧⌘S, save `echo {{name}}`, use it. You are asked for `name` and shown the filled line.
      *(automated: saved through the panel, filled in, and sent.)*
- [ ] ⇧⌘H after pasting into a pane. The paste is offered back, and Enter fills the pane
      without running it. *Not in the desktop lane: `pastehistory.dom.test.tsx` drives it
      through the mounted application instead — a real paste event, the real chord, and the
      bytes the pane sends read back — which leaves two claims for a person.* **Both are in
      `docs/MANUAL-TEST.md` §1h:** that something copied in another application is absent,
      which is the honest limit of what Tervin can see, and that the list is empty after a
      relaunch, which is what "in memory only" means.
- [x] In all three of the above: **Enter fills the pane and does not run.** Verify by pressing Enter and
      confirming nothing executed until you pressed Return again. *(automated: each
      scenario asserts no Block exists, then presses Return in the pane and asserts the
      Block that appears carries exactly the line the picker put there.)*
- [ ] ⌘K palette finds actions, panes and Blocks. *Partly automated as a side effect:
      `permission-gate.e2e.ts` and `failure-modes.e2e.ts` switch agent profile through the
      palette, so it opens, filters and runs an action. Panes and Blocks are not searched
      by any scenario.*
- [x] ⌘K, then type something no row matches. The empty state offers the next action
      instead of stopping: **Enter puts what you typed in the focused pane and does not
      run it**, which is the same rule as the box below and the reason the mockup's
      *"⌘⏎ runs it"* was not built. With no pane open it says there is none rather than
      naming a key that would do nothing. *(automated:
      `ui/src/components/palette.ranking.dom.test.tsx` reads the bytes back and asserts
      no newline is among them, and that no Block exists afterwards.)*
- [x] ⌘K, a Keyboard row with nothing to act on. Every bound action has a row, and six of
      them are *handled* with no focused pane — declining would send the chord to whatever
      is running in the pane instead — so the palette could not tell them from a row that
      worked. **Each one says what it could not do**, from the chord and from the row
      alike. *(automated: `ui/src/components/palette.sources.dom.test.tsx` empties the
      workspace of panes and presses all six, asserting a sentence for each; the sentences
      are `runAction`'s, so the two routes cannot drift apart.)*
- [x] ⇧⌘F, keyboard navigation. Arrowing past the fold **scrolls the selected row into
      view**: five sources at twenty rows apiece do not fit 72vh, and Return on a row
      nobody can see fills the pane with a command nobody read. *(automated:
      `ui/src/components/search.universal.dom.test.tsx` records `scrollIntoView` and
      asserts the element it was called on is the selected row, in both directions —
      jsdom does no layout, so the call is the claim rather than a pixel.)*
- [x] ⇧⌘F, universal search. Results are grouped by kind, and **a Block row fills the pane
      and does not run it** — the same rule, over a list of things that already happened.
      A prompt row opens its Thread instead, which is the other thing a picker may do.
      *(automated: `ui/src/components/search.universal.dom.test.tsx` reads the bytes back
      and asserts no newline is among them.)* **Manual, and not automatable in either
      lane:** whether the sentence an empty group shows is the true one for the workspace
      you are in — the Blocks group blaming shell integration on a machine that has it
      would be a wrong answer no assertion here can tell from a right one.
- [x] ⇧⌘F, the Scrollback group. It searches every pane rather than the one in front of
      you, and **the search itself moves nothing**: no pane's viewport jumps to a match and
      no pane is left holding a selection nobody made. Opening a row focuses that pane and
      scrolls to the line, which is opening a place and not running anything.
      *(automated: `ui/src/components/search.scrollback.dom.test.tsx` drives two real
      xterm instances holding different output, parks one of them away from the live end,
      and asserts both viewports and both selections after the scan — plus that nothing
      crossed to any pty when a row was opened.)* **Manual:** how it reads with a dozen
      panes across several tabs, where the per-pane bound is what decides whether the list
      is usable, and whether the row's tab-and-pane label is enough to tell two shells in
      the same project apart.
- [x] ⇧⌘F, the eight filters. Each one narrows and two narrow further than either, and a
      source that cannot answer one **says which filter stood it down** rather than
      drawing "no match" about a store nothing looked at — a path has no branch, a prompt
      has no exit status, and a line of scrollback has none of the eight. A control whose
      vocabulary cannot change the answer is not drawn at all: one machine means no host
      control, and an empty tag vocabulary means no tag control. **Seven of the eight can
      be set from the box today.** Tag is written, tested against SQLite and unreachable:
      nothing in the interface writes a tag — `block_set_tags` has no caller, which
      `ui/src/lib/ipc.registered.test.ts` asserts — so its vocabulary is empty on every
      install and its control is drawn nowhere. A vocabulary that could not be *read* is a
      different matter and says so, because a control missing for a failed query and one
      missing for an empty store look identical. *(automated in three
      places, deliberately: the SQL is `crates/block-engine/src/store.rs`'s `filter_tests`
      against a real database on disk and a real deleted git branch; the per-source
      answerability table is `crates/tervin-app/tests/universal_search.rs` against real
      stores and a real repository; the controls, the request they send and the rows drawn
      are `ui/src/components/search.filters.dom.test.tsx`, which also fails one vocabulary
      read and asserts the box names the control it could not build.)* **Manual, and not automatable
      here:** whether the branch and agent vocabularies read as useful on a machine with a
      year of history behind them — a hundred dead branches in one dropdown is a control
      that technically works, and the tests cannot tell that from one that is usable.
- [ ] ⇧⌘F, one character, against real history. **The cost is measured and published**
      — 55.83 ms across all four stores at 3,000 Blocks, 20,000 files and 500 commits,
      two thirds of it the commit source and most of that two `git` processes merely
      starting (`PERFORMANCE.md`, Universal search). *The measurement is automated and
      gates nothing: `crates/tervin-app/tests/universal_search.rs` prints it and asserts
      only that every source answered.* **Manual, because a measured number is not a felt
      one:**
      `docs/MANUAL-TEST.md` §3c asks whether that keystroke is a pause you notice, and
      whether the grouped list is readable at the speed you would actually read it. Both
      need a workspace with history in it; the testbed is too small to answer either.

#### What that rule is, and what it is not

The box above is a claim about pickers, and it used to be a claim about the whole
product. It is not one any more, so read it in its real shape before you rely on it:

> **A picker fills the pane. A sequence consented to in full may submit.**

The first half is unchanged and covers everything that offers you a line: the directory
jump, saved commands, command and paste history, the palette, universal search, the file
explorer, and the command stored in a launch configuration. All of them go through `writeToPane`, which
sends no newline, and the reason is in `layouts.ts`'s own header — the command was
written at one time and read at another, so the person at the keyboard gets the last
word. If a picker you are adding submits, that is a defect regardless of how safe its
command looks.

The second half is not "some surfaces are trusted". A picker's safeguard is that you
read the line at your own prompt before sending it, and where the thing *cannot* be read
there, that safeguard is unavailable and the consent has to move earlier — to a surface
showing the whole of what will be sent. **Exactly two do that, and adding a third needs
an argument this strong:**

- `ui/src/components/RemoteIntegration.tsx`, the precedent. A remote hook install is four
  kilobytes carried as one encoded command; nobody can read that at a prompt, and leaving
  it sitting on a remote command line is worse than not offering it. The script is
  rendered in full above the button, and `remote_integration_plan` returns both the script
  and the line that carries it, with Rust asserting that one decodes to the other — two
  renderings of an install are two chances to describe different ones. Its manual pass is
  `docs/MANUAL-TEST.md` §2.
- `ui/src/lib/steprunner.ts`, which runs a workflow's steps and a notebook's cells. A
  sequence's second step is meaningless until the first has run, so typing step one and
  waiting for a Return is not a smaller claim — it is the same sequence with you made
  into its scheduler. Consent is given to the sequence on a review screen listing every
  line, rendered by the host rather than assembled in the UI, and the carriage return is
  appended in that one module. Manual passes: `docs/MANUAL-TEST.md` §4c and §4d.

Neither is a bare write. `steprunner` puts every step through `rules_evaluate`, the route
where a denial genuinely denies, re-checks the pane between the approval and the write,
and refuses by name when the pane cannot report what a command did rather than submitting
the sequence and hoping. A step of several lines — a Warp `command:` is frequently one —
is submitted inside the framing a paste gets, because a newline written to a prompt is a
second Return in both zsh and readline; where the program in that pane has not turned
bracketed paste on there is no framing to be had, and the sequence is refused before its
first step rather than typed in a line at a time. What a real shell does with such a
submission is measured rather than assumed:
`crates/shell-integration/tests/real_shells.rs` drives zsh and bash through a PTY and
records that one framed paste is one command and one exit status in both, named as the
whole buffer by zsh's `preexec` and as its first line by bash's DEBUG trap. `RemoteIntegration` will not offer at all where it cannot tell
which shell the far side runs, because the script writes to one shell's startup file and
a guess writes to the wrong one.

### 4.6 Connections

*Manual throughout: needs a real `~/.ssh/config`, a real host, and a key in a real agent.
The e2e lane deliberately removes `SSH_AUTH_SOCK` and points `HOME` at a throwaway profile
with no SSH configuration in it, precisely so a developer's own hosts cannot change what a
run does. `session-manager` covers the config parsing and reachability against a real TCP
listener and a real closed port.*

- [ ] ⇧⌘O. Your `~/.ssh/config` hosts are listed.
- [ ] A host whose key is not in the agent shows **key not loaded**. Check with `ssh-add -l`.
- [ ] Press *check* on a real host. It reports "N ms to connect", never "latency", because
      SSH does not report round-trip time.
- [ ] A host behind `ProxyJump` says **not checkable**, not unreachable.
- [ ] Open an SSH host. The pane connects and is marked remote.
- [x] Press *name* on a host, call it something that is not its alias, and Save. It appears
      under **Saved connections**, the row previews `ssh -t -o SendEnv=LC_TERVIN <alias>`
      — the marker a remotely installed hook reads, on the command line rather than beside
      it so the preview is the whole command — and opening it starts
      that command with your name on the tab. *(automated in two halves:
      `crates/tervin-app/tests/connection_profiles.rs` saves through a real SQLite store,
      closes it, reopens it and asserts the label and the command survived — which is what
      "survives a restart" means; `connections.saved.dom.test.tsx` asserts the pane opens
      the command the row previewed, character for character. Still worth doing by hand
      once against a real host.)*
- [ ] Naming an SSH host offers no directory field, and says why: the session starts where
      the far side puts you. Naming a *shell* does offer one, and the pane opens there.
- [x] Kill an SSH session from the far side — `pkill -u $USER sshd` on the host, or simply
      `exit`. The pane says **Disconnected** with the status `ssh` reported, and
      **Reconnect** starts a *new* shell rather than claiming the old one is back.
      *(automated: `terminal-reconnect.dom.test.tsx` drives the real `pane://exited` event
      into a real pane and asserts both the copy and that the second spawn is the same
      command. What it cannot check is the far side actually being gone, which is the
      whole reason the copy says so.)*
- [ ] *(automated — `session-manager` and `shell-integration/tests/real_shells.rs`)* A shell
      no test has ever driven says **Blocks unverified**, and its tooltip says what the hook
      is meant to do and that nobody has watched it do it. PowerShell is exactly that case:
      no machine that has run this suite has had `pwsh` on it. It does not say "not
      supported", which would be a claim in the other direction — the hook is injected, and
      what comes back is simply unknown. `sh` is *not* this case any more: `real_shells.rs`
      drives the real `/bin/sh` and the row says what was seen. **fish is now in between**,
      and its row is behind the evidence rather than ahead of it — §2 says what has been
      watched from a real fish, what has not, and why the row is left as it is.

### 4.7 The smaller things

*Manual throughout: each of these is a judgement about what is on screen — whether a header
is in the way, whether a theme is legible, whether a tab strip overlaps. Frames from every
scenario land in `artifacts/e2e/screenshots/` and are worth a look, but a picture there is
evidence for you rather than an assertion: nothing compares one of them against anything.
Three surfaces are compared against committed pictures — the top bar, the status rail and
one overlay card — and none of the boxes below is one of them; §2 says what that lane
covers and what it does not.*

The three appearance boxes here are the short form. `MANUAL-TEST.md` §9a is the long one —
theme by theme with the whole ANSI palette on screen, the light themes read for whether
colour is still state rather than decoration, and the tab strip on four sides with the
explorer beside it — and its §9b to §9f carry the rest of what the appearance work added:
writing a theme, following the system setting, terminal profiles, launch configurations and
the global hotkey, each saying which tests cover it. Nothing here restates their reasoning,
and ticking these three is not ticking those.

- [ ] Scroll three screens up in a long build log. A header pins the command that produced
      it. Scroll back down and it disappears.
- [ ] Open `vim`. The header does not appear over it.
- [x] Paste a multi-line command. You are warned before it runs. *(automated:
      `terminal-paste.dom.test.tsx` mounts a real pane and dispatches a real paste event,
      and asserts on what reached the PTY rather than on the dialog — "before it runs" was
      the half that was false, because xterm's own paste handler ran first and sent the
      text while the warning was still being rendered. Still worth doing by hand once:
      jsdom is not the WebView.)*
- [x] Option-click inside a path in output — `src/main.rs:42:8` from a `cargo` error will
      do. The whole location is selected, not the word under the pointer; Option-click in
      ordinary prose takes the word, and in the empty space past the end of a line takes
      the line. Right-click the same path and the menu offers **Select path**, which is
      the route for anyone who does not know the chord. *(automated:
      `terminal-select.dom.test.tsx` mounts a real pane, prints the line through the PTY
      callback and reads the answer back with `selectionInPane`. Worth doing by hand
      because jsdom performs no layout, so the test supplies the pane's geometry and the
      one thing it cannot check is that the cell under a real pointer is the cell that
      gets expanded. Double-click by word and triple-click by line are xterm's own and
      unchanged.)*
- [ ] Switch theme while `vim` or a TUI is running. A program that subscribes to colour-scheme
      changes restyles itself. The same thing driven by the *operating system* rather than by
      hand — "follow the system light/dark setting" — is its own pass, in
      `MANUAL-TEST.md` §9c, because nothing in this repository can toggle macOS's appearance.
- [ ] Settings, all 15 themes. Every one is legible, including the light ones. *The contrast
      each one measures is asserted in `design/contrast.test.ts`; legibility is not a ratio,
      which is why this box stays.*
- [ ] Tab strip on each of the four sides. Nothing overlaps.
- [ ] `⌘=` / `⌘-` / `⌘0` for font size.
- [ ] Toggle the file explorer, click a file, its path is typed into the pane.

### 4.8 Things that should fail gracefully

Worth doing, because this is where most software is careless. Two of the five can be caused
from a test — an action rather than a differently-built machine — and those two are:

- [x] Point an agent profile at a binary that does not exist. It should say which binary,
      not throw. *(automated: `failure-modes.e2e.ts` asserts the binary is named twice, when
      the profile is added and again when a Thread on it fails to start, and that the
      composer is still there afterwards.)*
- [x] Kill a pane's shell from outside (`kill -9`). The pane reports it exited. *(automated:
      the pid comes from the shell itself, so nothing else can be signalled by mistake.)*
- [ ] Open Tervin in a directory that is not a git repository. Review says so; nothing errors.
      *Manual: the lane's fixture is a git repository on purpose, since everything else
      asserts against its history.*
- [ ] Open it in a very large repository. It stays responsive while the index builds.
      *Manual: "responsive" is a judgement, and a large repository is a machine you have
      rather than an action you take.*
- [ ] Revoke network access, then use an agent. The failure explains itself. *Manual: the
      lane does not control your network, and an agent that needs one needs an account.*

### 4.9 Triggers

*Manual throughout, and the desktop lane covers none of it — there is no trigger spec in
`tests/e2e`. What is automated is scoped in §2: the matching, the line numbers and the
capture write are driven through real PTYs and a real store, and the two dispatch actions
are driven in `ui/src/lib/triggers.test.ts` and `triggers.thread.test.ts` against ports
rather than against a host. The boxes below are the joins between those halves, plus the
things nothing here can reach. `MANUAL-TEST.md` §4g to §4j run them in full; these are the
short form and ticking them is not ticking those.*

- [ ] A trigger you wrote in **Settings → Triggers** matches output in a live pane, and the
      number the panel reports as matching moves only when the host says it did.
      *`settings.triggers.dom.test.tsx` drives the panel against stubbed commands and
      `cargo test -p tervin-app` drives the commands with no panel; nothing joins them.*
- [ ] A trigger's `run` reaches Tervin Rules as `trigger “<name>”` and nothing is typed at
      the prompt until a rule or a person allows it. *The route is asserted from both ends —
      `evaluate_action`'s audit rows in Rust, the gate calls in `triggers.test.ts` — and
      never once through a real window into a real shell.*
- [ ] A trigger's `run` is typed at a prompt and never into a running command. *A match
      arrives during a command by construction, and what says the pane has come back is
      `block://finished` for the Block the match happened in. `triggers.test.ts` drives the
      wait against a Block event delivered the way the host delivers it; what no test has
      ever done is watch a trigger fire against a program that reads stdin — a dev server in
      raw mode, a `[y/N]` — which is the case the wait exists for.*
- [ ] A trigger that asked to say so puts one row in the notice rail and keeps it. *The
      window and the tally are `triggers.notice.test.ts` on a fake clock, and the rail is
      `app.triggers.dom.test.tsx` over a thousand synthetic matches. Neither is a pane
      producing output at the rate a real build does, and neither watches the terminal
      redraw while it happens; `MANUAL-TEST.md` §4j is the only place that is judged.*
- [ ] A trigger's `start_thread` with the output attached starts a Thread that carries the
      failure. *Needs an agent account, so nothing in this repository has ever run it: what
      is tested is that the attachment is built, capped and stated, not that a provider
      received it.*
- [ ] A `.tervin/triggers.toml` that changes under a running Tervin turns its committed
      command off within the second. *The staleness is a `cargo test -p tervin-app` case;
      `git pull` arriving while the app is up is nobody's test.*

**What no test observes at scale, and it is a cap rather than a measurement.** The
reporting limit — 1,000 matches per pane per second — is asserted by feeding the scanner
1,500 matching lines in one call and counting what came back, which takes microseconds. So
what is proven is that the counter engages inside one window. Nothing proves the window
*rolls* correctly under sustained load, nothing measures the reported-hit cost above the
cap, and nothing runs fifty triggers against a live build for an hour: fifty is a
benchmark corpus and a unit test, never a pane somebody left open. The same is true of the
lock every pane's matching serialises on, which `PERFORMANCE.md` names and nobody has
measured. If you are doing the manual pass, `MANUAL-TEST.md` §4j is the closest thing to
this — a few thousand real compiler warnings in one Block — and it is minutes rather than
an hour.

### 4.10 First run, and how much Tervin explains

*Manual throughout, and the desktop lane covers none of it by design: `tests/e2e/fixture.ts`
seeds the `onboarding` row so no scenario opens onto the setup dialog. What is automated
is scoped in §2 — the survey and the applying against throwaway home directories, the
dialog's four rows in jsdom against a supplied survey — and none of it has ever been your
machine's own configuration. `MANUAL-TEST.md` §0 runs this in full; these are the short
form and ticking them is not ticking those.*

- [ ] On a profile with no `onboarding` row, first launch opens **one dialog of four rows
      over a terminal that is already running**, and Escape at any row leaves that
      terminal usable. *`escape_at_any_row_leaves_a_usable_terminal` asserts it against
      the pane's real helper textarea in jsdom; whether what you land in is usable is
      yours.*
- [ ] `n of 4 done` is four rows you can read, nothing else in the dialog is a number you
      cannot check by reading the list beside it, and a source that is not on the machine
      draws nothing rather than a row saying zero.
- [ ] Unticking everything and pressing Apply changes nothing on disk. *This is
      `declining_every_item_changes_nothing_on_disk` against a real home instead of a
      built one — see `MANUAL-TEST.md` §0b for the digest to take.*
- [ ] In Guided, a Block carries **one** sentence and never two, and most commands carry
      none. In Standard and Expert there is no line, and **nothing else on any surface
      moves** between the three levels.
- [ ] A high-risk approval asks the same question on Expert as on Guided.
      *`expert_mode_removes_no_safety_confirmation` is a scan of the confirmation surfaces
      and `a_new_confirmation_cannot_be_added_without_being_named_here` fails when a new
      one appears unlisted; neither has pressed Deny on a real agent.*

**What is written down rather than tested, because nothing reads it.** Onboarding does not
read iTerm2's or Terminal.app's keybindings, and does not read VS Code's default keymap —
only your own `keybindings.json`, which is listed with its path and mapped onto nothing.
Terminal.app's palette is reported as a refusal with its reason rather than decoded. The
flow says none of this, because it makes no claim about any of it; `MANUAL-TEST.md` §0b is
where the absence is recorded so it is not rediscovered as a bug.

---

## 5. If you find something

The most useful report includes which of the above it was, what you expected, and what
happened. If it is a terminal-fidelity problem, the program and its exact output matter more
than a screenshot.

Two things to check first, because both have bitten during development:

1. **Is the shell hook loaded?** Settings, Shell integration says so per pane. Without it
   there are no Blocks, and that looks like a bug in Blocks.
2. **Which agent profile is active?** Two profiles can drive the same runtime against
   different installs and different accounts. The Thread header says which.
