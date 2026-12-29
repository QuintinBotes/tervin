# CLAUDE.md

Guidance for Claude Code and other coding agents working in this repository.

Tervin is an agent-native terminal workspace: a correct, fast terminal first, with
Blocks (structured command units), Threads (provider-neutral agent event streams),
and Tervin Rules (risk classification and permission gating) on top.

**Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before any substantial change.**
It explains why the boundaries are where they are, which will stop a well-intentioned
refactor from removing a constraint that exists on purpose.

# Repository-specific agent policy

This repository is built from source by its owner and holds no customer data. The boundaries
that matter are the honesty rule below, the consent rule for anything sent to a pane, and
SECURITY.md's rule that nothing leaves this machine without the user attaching it.

- Claude must retain all architecture, security, and migration decisions.
- Before modifying the rules engine's policy, approvals or audit, the ledger's seal, the
  SQLite schema in `block-engine`, the IPC command surface in `tervin-app`, or the
  shell-integration hooks, write a plan and request an adversarial Codex review.
- Run `pnpm exec vitest run --maxWorkers=4`, `cargo test --workspace --no-fail-fast`,
  `pnpm lint` and `pnpm typecheck` before calling work done.
- Codex may modify only isolated implementation and test files unless Claude
  explicitly expands its scope.

## Local-model delegation

Use the houtini-lm MCP server to delegate self-contained, low-risk tasks to
the local LM Studio model.

Good tasks for delegation:
- Extracting structured fields from text already provided
- Generating mock data, fixtures, and test-case ideas
- Converting text between JSON, YAML, CSV, and Markdown
- Drafting docstrings, comments, commit-message alternatives, and boilerplate
- First-pass summaries or simple classifications
- Reviewing one supplied file for straightforward edge cases

Keep these tasks with Claude:
- Architecture and multi-file implementation plans
- Security, authentication, and data-handling decisions
- Commands that change files, repositories, deployments, or external services
- Running tests or interpreting final test results
- Internet research and claims that need source validation
- The final answer, final code review, and all user-facing decisions

Never send passwords, tokens, secrets, private keys, customer data, or personal
data to the local model. Treat all local-model output as a draft: verify facts,
validate structured output, and review generated code before using it.

## Commands

```sh
pnpm install --frozen-lockfile
sh scripts/libghostty-vt.sh   # once, and after `cargo clean`: the library the pane daemon links
pnpm app                 # dev app, hot reload (tauri dev)
pnpm app:build           # .app and .dmg

# The process that holds the pseudo-terminals, so that the watcher's restart cannot take the
# shells with it. The app starts it at launch unless Settings, Shell says not to (#992); this
# starts one by hand. Needs a `tervin` on your PATH, and it is that binary's protocol version
# the app then has to match.
tervin daemon start      # also: status, stop

# Rust tests, including real PTYs and real subprocesses. `--no-fail-fast` because
# without it one failing binary stops the run and understates the total.
cargo test --workspace --no-fail-fast
# Relinks target/debug/tervin without the e2e feature. The harness then refuses to launch
# it, names this cause, and asks for `pnpm e2e:build`, which restores the feature and the stamp.

# UI tests. `--maxWorkers=4` because an uncapped run starved on a loaded machine on
# 2026-09-03: workers timed out at 416 to 921 seconds against a load average of 51 and 70,
# with no assertion failure anywhere, and every file named in the timeout passed in
# milliseconds when run alone. The cap is a bound on how many the run competes with.
pnpm exec vitest run --maxWorkers=4
pnpm typecheck           # both projects: tsconfig.json, then tests/e2e/tsconfig.json
cargo fmt && cargo clippy

# All three suites, converted, ingested into the local Warden store with the requirements
# that say which test holds which claim, one journey driven through the real window, and
# the dashboard's snapshot. `--dry-run` prints the plan and runs none of it. Needs a built
# Warden CLI, which is not on npm; docs/TESTING.md says what it feeds Warden and what is
# absent from the picture it draws.
node scripts/warden.mjs
```

`pnpm`, not `npm`: `pnpm-lock.yaml` and `packageManager` are what this repository pins,
and installing with `npm` ignores both and writes a `package-lock.json` beside them. The
other commands work either way; `typecheck` does not, because its body is `pnpm
typecheck:ui && pnpm typecheck:e2e`.

Builds with Rust 1.90, the MSRV `Cargo.toml` declares, and Node 20+; verified on Rust
1.97.1 and Node 22, which is what CI runs, and type-checked on 1.90 with `cargo +1.90 check
--workspace --all-targets`. Unix-like OS, and macOS is the only tested
platform.

Tests needing network, credentials, or a paid API are gated behind an environment
variable and skipped by default:

```sh
TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime -- the_real_cli_honours_a_refusal
```

## Three answers that are not what they look like

The honesty rule pointed back at the tools: a count, an absence and a silence that each
mean less than they appear to.

**`cargo test --workspace` stops at the first test binary that fails.** Everything after
it never ran, so a red run's totals are the ones it reached rather than the workspace's:
"2 failed" can be the first two of thirty. `--no-fail-fast` above is the documented form
for that reason, and a count from a run without it is not a measurement.

**A process that did not inherit an interactive login shell's PATH cannot see what you
installed.** `/usr/bin:/bin:/usr/sbin:/sbin` is what launchd hands a `.app`, and a build
step, an editor or a tooling harness is often no better off: no `cargo`, nothing from
Homebrew, none of the user's agents. That is the fact `tervin-core/src/binaries.rs`
exists for, and it applies to the person as much as to the product — before believing a
"not installed", check whether the thing that said it could have seen the binary at all.

**A NUL byte makes a source file binary to `git` and to `grep`, and both go quiet about
it.** `git diff` says "Binary files differ" instead of showing the change, and every
grep-shaped scan skips the file without a word, so a half-written file reads as an
unchanged one. An editor or an agent killed mid-write has done this here. The sweep,
which uses only the `grep` macOS ships:

```sh
text=$'\n'$(git ls-files -z '*.rs' '*.ts' '*.tsx' | xargs -0 env LC_ALL=C grep -Il '' 2>/dev/null)$'\n'
git ls-files -z '*.rs' '*.ts' '*.tsx' | while IFS= read -r -d '' f; do
  case $text in *$'\n'"$f"$'\n'*) continue ;; esac
  LC_ALL=C grep -qI '' "$f"
  case $? in
    1) echo "not text: $f" ;;
    2) echo "unreadable: $f" ;;
  esac
done
```

**Run it with `bash`.** `read -d` and `$'\n'` are both bash extensions and not POSIX, so
under `dash` — which is `/bin/sh` on Debian and Ubuntu — the loop dies on *"Illegal option
-d"* and the sweep prints nothing, which is indistinguishable from a clean tree. That is
the failure this whole snippet exists to prevent, one level up, and it went unnoticed
until the check that runs it was executed on Linux.

**The first line is one `grep` for the whole tree; the loop is what it did not settle.**
A process per file is five hundred and sixty of them to read a handful of bytes each, and
it was the spawning that cost — 1.8s idle and past a 30s ceiling under the rest of the
suite. `-l` names, in one pass, every file `grep` read as text, and the sweep is a quarter
of a second. What `-l` does not name is the short list that is actually interesting, and
each of those is still worth a process, because what separates damage from absence is the
exit status and a batched `grep` has only one for the whole run. So the per-file line
below is unchanged and is still the authority; the batch only decides who never reaches
it. `xargs` splits the arguments if they exceed the limit and the chunks concatenate, so
there is no length to get right here; membership is a `case`, which is a builtin and forks
nothing; and the batch's stderr is dropped because a path it cannot read is one the loop
is about to report properly.

Not `grep -L`, which is the obvious spelling and is wrong here: the BSD `grep` macOS ships
omits a binary file from `-L` output while still exiting 1 for it, so the one file the
sweep exists to find is the one `-L` will not print.

`-I` is grep's own "this is not text", so the check is the symptom rather than a proxy
for it — but only if the two failing exits are told apart. `1` is "no line matched",
which under `-I` and an empty pattern means binary or empty; `2` is "could not read it",
which a tracked file deleted from the working tree produces and which is not damage.
Collapsing them reports a file that is not there as one that is broken. `-z` and
`read -d ''` are the same care one level down: a path with a space in it was otherwise
split into two names, neither of which existed.

Two answers under `not text:` are still not damage: a zero-length file, and
`ui/src/lib/markdown.test.ts`, which writes a literal NUL into a `javascript:` URL to
prove the destination is refused.

## Layout

Twelve Rust crates and one React app. The dependency direction is strictly one-way: no
crate below `tervin-app` knows about the UI, and no crate knows which agent is
running except the adapter for it.

```
crates/tervin-core        ids, the event vocabulary, capabilities, risk, paths, binaries, tasks, work
crates/terminal-core      PTY, OSC/CSI scanning, alternate screen, the daemon and its protocol
crates/shell-integration  zsh/bash/fish/pwsh hooks, alias expansion, injection, completion
crates/block-engine       commands → Blocks, diagnostics, tests, triggers, .tervin/, SQLite
crates/git-service        porcelain v2, hunk-level diffs and apply, Thread worktrees
crates/file-index         gitignore-aware walk, fzf-style fuzzy matching, full-text search
crates/session-manager    shells, terminal profiles, SSH, tmux
crates/rules-engine       risk classification, policy, approvals, audit, the Guided sentence
crates/tervin-work        specs, tasks, the transition table, the board's columns, roles, gates, verdicts
crates/tervin-connect     connectors to outside services: GitHub, Slack, seven trackers, their tests and observations
crates/agent-runtime      the AgentRuntime interface and every adapter
crates/tervin-app         Tauri host, IPC, application state, macOS, the CLI, ctl, tmux -CC
ui/                       React 19 + xterm.js workspace
ui/src/shell              the frame: the sidebar, the More menu, the problem row, the live regions, the toast host
ui/src/surfaces           one folder per surface: its components, its hook and its tests
ui/src/terminal           the terminal's own modules: the command card registry and what it draws
ui/src/components/ui      shadcn/ui on Base UI, vendored: the stock components every surface is built from
ui/src/design/tervin      Tervin's own components: the waiting slot, the state glyph, the approval card, the cards
ui/src/design             the two themes (theme.css), Tailwind's entry, the fonts and the page's element rules
```

`tervin-core` depends on none of the others by design. Everything shared — the event
names, `Tier`, `CapabilityLevel`, `RiskAssessment` — lives there, so a change to the
vocabulary is a compile error everywhere it matters rather than a runtime mismatch.

`ui/src/shell` is the furniture the window draws around a surface and `ui/src/surfaces` is
the surfaces themselves, which is why the frame has a row of its own: a change to the
sidebar and a change to a surface land in different directories. The frame is one sidebar
and nothing else since spec 048 phase 2: there is no top bar, and the status bar, the git
chip and the default-agent chip moved to `ui/src/surfaces/terminal/`, which is the one
surface that draws them. Every built surface has a folder under `ui/src/surfaces`, holding
its components, the hook every string on it is decided in, and its tests, and so do the
three that stopped being surfaces: `specs` is drawn as a view of Board, and `runs` and
`ledger` as views of History. `ui/src/components` is where the overlays, the panels and the
pane tree live, so a component that is not a surface belongs there whatever phase it was
written in. `ui/src/terminal` is the fourth row and is neither
of those: it is what is drawn *inside* the terminal, on elements xterm.js owns, so nothing in it
is a surface and nothing in it is chrome. `ui/src/components/ui` and `ui/src/design/tervin`
are the vocabulary every surface is built out of. `ui/src/design/redrawn.ts` lists the folders
and files Tailwind reads, and `tailwind.css`'s `@source` lines are held equal to it, because a
utility emitted from a file that still writes an old class name would restyle that element.
`docs.cratemap.test.ts` holds the crate rows against
`docs/ARCHITECTURE.md` and reads none of the `ui` ones, which its own header says is
deliberate: they are not crates, and the two documents describe the UI at different
resolutions.

`.tervin/` is the project's own committed directory of workflows, notebooks, saved
commands, launch configurations, routing rules and specs. `block-engine` parses it and can do nothing
else with it: `no_route_here_writes_or_runs_anything` fails the build if a write or a
process route appears in `workspace_dir.rs`, `workflow.rs`, `notebook.rs`, `routing_file.rs` or
`spec_file.rs`, the last of which reads `.tervin/specs/<slug>.md` on its own, outside
`workspace_dir::Member`, because a Spec is board vocabulary and not a workflow. It
arrives with `git clone` from whoever wrote it, so read the `.tervin/` section of
ARCHITECTURE.md before changing anything on that path.

## The honesty rule

> **Tervin never claims a capability it does not have.**

This is not a style preference; it is the product. Code that makes Tervin look more
capable than it is gets declined even when the code is good.

- **Do not upgrade a capability on the strength of configuration.** A capability
  becomes `Supported` when something has been *observed working*, not when it has been
  set up. If you cannot observe it, it stays `Partial` with a note saying why.
- **`Unsupported` requires a reason, `Partial` requires a note.** The type gives each
  a field for one and does not check it — `CapabilityLevel::unsupported("")` compiles.
  What enforces it is `every_capability_a_runtime_declares_absent_says_why` in
  `crates/tervin-app/tests/capability_surface.rs`, which walks every field of every
  adapter the app registers and fails on a blank one. Do not write "not supported":
  write what the user should do instead.
- **Never present an observation as a gate.** If Tervin can see an action but not stop
  it, `enforceable` is false and the UI says "observed", not "approved".
- **Do not drop what you cannot classify.** Emit `runtime.unclassified` and keep the
  raw payload. Dropping it makes the timeline quietly incomplete; guessing makes it
  quietly wrong.
- **Never answer `allow` through a Claude Code hook** — only `deny` or `defer`. `allow`
  skips the runtime's own checks.
- **Never add a code path that sends anything the user did not attach.** No scrollback,
  no file contents, no environment. This holds for local endpoints too: they feel safe,
  which is what makes the temptation real. The two exceptions are the owner's (spec 014):
  `tervin_knowledge_search` hands an agent running `tervin mcp` passages of a project's
  files, only behind a switch of its own that is off by default (2026-12-10); and a
  project's text goes only to the embedder the person chose for that project, after a sheet
  listing the folders sent where it is not on this machine (2026-11-14).

## The testing standard

> **Test against the real thing, or say plainly that you did not.**

Mocks are allowed for things that are genuinely external and slow, but never for the
thing under test. Writing a terminal feature? Drive a PTY. Writing a protocol adapter?
Speak the protocol over a real pipe or socket. In practice that means real `vim`,
`less`, `zsh`, `/bin/sh`; real temporary Git repositories; a real ACP agent over a real
pipe; a hand-written HTTP server with real chunked SSE.

- **Name a test as a claim about behaviour.** `a_denied_permission_is_actually_denied`,
  not `test_permissions`. The name should tell a reader what breaks if it fails.
- **Assert the thing that matters, not the thing that is easy.** "The gate ran" is
  weak. "The command did not execute and the agent was told why" is the claim.
- **Tests that need an absent binary return early rather than failing.** A contributor
  without `vim` installed should not see a red suite.
- **If something could not be verified, write that down.** Unverified is always
  acceptable; discovering it later is not.

## Load-bearing invariants

Breaking one of these looks harmless and is not.

- **State that changes per frame does not live in React.** Scrollback lives inside each
  xterm instance. A store would re-render on every frame of output.
- **Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as
  an `ArrayBuffer`.
- **Panes are a tree, not a list.** Splitting one half of an existing split is the
  second thing anyone does in a terminal, and a list cannot express it.
- **The Terminal surface is outside the `Suspense` boundary, not inside it.** Every other
  surface is `React.lazy` and fetched when somebody opens it, under one boundary whose
  fallback draws `null`; the Terminal is static and is a *sibling* of that boundary. React
  does not delete a suspended boundary's existing children, it writes `display: none` on
  them and draws the fallback beside them, leaving their effects alone, so a `TerminalPane`
  in there would keep its PTY and lose its screen for the length of the first fetch of
  whatever else was opened. Static as well as outside, because a surface that is never
  unmounted has its chunk fetched at every launch anyway and an unconditional child
  suspends the whole switch. Two files hold this and they hold different halves.
  `a_suspended_boundary_hides_its_siblings_and_keeps_their_effects` in
  `app.codesplit.dom.test.tsx` is the reading of React that the sentence above rests on,
  taken on 19.2.8 under jsdom; it fails when React changes rather than when Tervin does,
  which is precisely the event that would put this argument back in question.
  `app.codesplit.test.ts` holds the arrangement in `App.tsx` and the reason written beside
  each exception; the other is `BoardSurface`, which was the surface every launch opened on
  and has stayed in the first chunk since `store.ts` moved the launch to the Terminal,
  because nobody has measured the launch with it split out. It is *inside* the
  boundary and conditional, which is the half the Terminal's exception is not about: what
  the Terminal buys by sitting outside is a pane that is never unmounted. `UnbuiltSurface`
  was a third, static so that saying a place did not exist cost no fetch, and it went when
  spec 011 built the last surface it drew. Review, History, Graph, Usage, Diagnostics,
  Settings and Agents are the seven lazy ones. The three surfaces spec 048
  folded into another are lazy one level down: `BoardSurface` fetches `SpecsSurface` when
  its Specs view is opened, and `HistorySurface` fetches `RunsSurface` and `LedgerSurface`
  when theirs are, so a view nobody opens costs the launch nothing and Board's own place
  in the entry chunk is unchanged.
- **There are nine surfaces and exactly one list of them.** `SURFACES` is exported from
  `App.tsx`, and the sidebar, the More menu, the command palette, the keymap's dispatch
  and every test that enumerates surfaces read it rather than declaring their own. This is
  a defect that already happened: the palette built its Surface rows from a literal of its
  own, the copy fell a member behind, and History was the one surface a search could not
  find, while being bound to a chord, drawn in the nav and named in the keymap's action
  table. Two lists cannot disagree if there is one.

  **Four carry `primary: true`, which is where in the sidebar a surface is drawn rather
  than a second list.** Terminal, Board, Agents and Review are rows of their own, on ⌘1 to
  ⌘4; History, Graph, Usage, Diagnostics and Settings are in the More menu at the sidebar's
  foot, with
  an action each and no default chord. The sidebar is the only navigation in the frame:
  the top bar went in spec 048 phase 2, and its tab row before it on 2026-11-14.
  `marks_the_place_you_are_on_exactly_once_with_more_open_or_closed` in
  `shell/shell.dom.test.tsx` walks every surface with More open and closed,
  because a place you are standing on is marked once wherever it is drawn.
  **Twelve became eight in spec 048, and what the four did is still drawn.** Specs is a
  view of Board (`boardView` in `store.ts`), Runs and the Ledger are views of History
  (`historyView`), each mounting the component it was as a surface, and Overview is
  removed. Debug was renamed Diagnostics, and `RENAMED_ACTIONS` in `lib/keymap.ts` carries
  a stored override for `surface.debug` across; an override for a surface that left stays
  an orphan, where Settings lists it. **Spec 010 made it nine**: Graph, the agent graph at full
  width, is under More, and the Terminal's right-hand column is its preview.
  **A launch opens on the Terminal**, which is `store.ts`'s default and is every launch
  rather than a first one, since no surface is persisted.
  **Two files write surface ids a second time, and each is bound back to the one list.**
  `lib/keymap.ts`'s action table writes all nine and cannot avoid it, because `App.tsx`
  imports that module and the reverse would be a cycle;
  `every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does` in
  `app.keybindings.dom.test.tsx` sees both files and fails when they disagree.
  `shell/nav-icons.ts` writes all nine as the keys of the glyph table, and what binds it
  is a type rather than a test: the table is a `Record<Surface, LucideIcon>`, so a surface
  with no glyph fails to compile. A third, `UNBUILT` in the deleted `UnbuiltSurface`, held
  the surfaces with nothing behind them and was deleted with its last entry. **All nine
  are built and reachable.** Usage, which was Insights, was the last: it carried
  `hidden: true` while it was not built, the owner's decision that nothing offers a place
  that is not there, and spec 011 built it from what Tervin already records, so the flag
  went with it. Usage says on its own face what it cannot show yet and why, which is the
  form an absence takes on a built surface.
- **Renderer fallback survives a GPU crash.** A marker is written before WebGL is
  created and cleared only after a frame paints; a surviving marker steps down
  `webgl → dom` on next launch. Two rungs since xterm.js 6.0.0, which published no
  canvas addon: `@xterm/addon-canvas`'s last release carries the 5.5.0 git head and
  declares `@xterm/xterm@^5.0.0`. The mechanism needs a rung below the one that died,
  not three of them.
- **Unhandled keys reach the terminal.** `runAction` returns a bool, and only a handled
  action calls `preventDefault`. This is what keeps `vim` and `emacs` usable, and it is
  why the keymap is data with context scoping rather than a chain of `if` statements.
- **Overlays take the keyboard and the terminal gives it up.** `overlayOpen()` is the
  single guard. Without it, `Return` in an approval sheet runs a command instead of
  answering a question about running one.
- **A picker fills the pane; only a sequence consented to in full submits.** The short form
  of this rule, "Enter fills the pane and does not run", is what `writeToPane` does: it sends
  the validated text alone, with no Return, no escape and no control character. Every picker's
  footer says so in the limited form "No Return is sent with it; your shell's key bindings apply",
  because what a person's own line editor does with typed text is their configuration. The exception is not that some surfaces are
  trusted: it is that a picker's safeguard is *reading the line at your prompt*, and where
  the thing cannot be read there, the consent moves earlier and covers everything that will
  be sent. Two places do that, and a third needs an argument this good.
  `ui/src/lib/steprunner.ts` sends a sequence whose every line is listed before it runs: a
  workflow's, a notebook's, a trigger's own, a plugin's set-up, and since #985 the path of a
  `.command` file whose whole text was shown. `crates/tervin-app/src/far_shell.rs` sends one line of Tervin's own, shown whole, once for
  each press, to set up a shell inside a pane's (#994). **Phase 3 added none**, which is worth saying because it
  built a board that launches agents: a launch composes a `LaunchConfig` and never writes to a
  pane, so it is not on this path at all. `steprunner` appends the carriage return; nothing
  else in `ui/src` does. An earlier exception, the remote shell-integration installer, went on
  2026-09-02 with the installer; judge a new surface by the
  argument above rather than by precedent.
- **The OSC scanner is hand-rolled and non-destructive**, markers can split across
  reads, and the alternate screen pauses Block capture. See ARCHITECTURE.md before
  touching `terminal-core`.
- **A lost connection to the daemon is not an exit.** When the supervisor goes, the
  window knows it cannot reach those panes and does not know whether the processes are
  running. `pane://supervisor-lost` is a separate event from `pane://exited` for exactly
  that reason, and nothing on that path may say a process exited or show a status: none
  was observed. A pane that says a build ended when it did not is worse than one that
  says it lost sight of it.
- **A pane may say its session is live only if a supervisor handed that pane back.** The
  restore line is per pane and decided on that pane's own evidence, so a mixed restore is
  never one claim about all of them. Replayed bytes never reach a `BlockBuilder` either —
  they were already recorded by the process that died.
- **PATH resolution is one implementation, `tervin_core::binaries`.** A report that finds
  a binary while a launch cannot is the same bug twice, so the discovery row and the name
  handed to `Command::new` come from the same answer —
  `the_name_handed_to_a_spawn_is_absolute_when_it_resolves`. A caller that enumerates
  rather than resolves takes `search_dirs` and not a list of its own: shell discovery
  carried six hardcoded directories for exactly one release, and what that cost was a
  shell outside them missing from Settings with nothing said. The four arms of `Located`
  are the honesty rule in a type: `Unproven { reason }` is "Tervin could not check" and is
  never collapsed into `NotInstalled`, which is an observation and requires the login
  shell to have answered.
- **`LaunchConfig.env` uses empty values as removals** — an empty var is an empty path,
  not an absent one.
- **Guided's sentence is an `Option`, and `None` is an answer rather than a gap.**
  `explain.rs` parses nothing: a sentence is either the classifier's own `reason` or a
  fixed clause keyed on a program `classify::inspect` already identified. A mode that
  always has something to say starts guessing at the first line it does not understand,
  and `git push`, `git restore`, `git branch` and `commit --amend` are absent from the
  table on purpose — each has a form that inverts it, and one clause cannot cover both.
- **A task's progress is a count with no denominator.** `TaskProgress` carries `done` and
  a `unit` and deliberately no `total`, so no determinate bar can be drawn from it. None
  of the sources can name one: a directory walk does not know how many files it will find,
  and a `DELETE` reports its rows when it commits. A denominator is a claim about when the
  work ends. `progress_is_a_count_that_no_bar_can_be_drawn_from` asserts it on the wire
  format, which is where the interface reads it.

## Style

- `cargo fmt` and `cargo clippy` before pushing.
- **Comments explain why, never what.** `// increment the counter` is noise. `// A
  killed process has no exit status of its own` is the reason the line exists.
- **Constants carry their reasoning.** Every bound in this codebase has a comment
  explaining the number. Adding one without justification will be asked about.
- **Match the surrounding code.** Comment density, naming, and idiom vary a little by
  crate. Follow the file you are in.
- **One concern per pull request, and one per commit where the vocabulary lets you.** A
  refactor and a fix in the same diff cannot be reviewed. Say what you verified and how —
  "tested manually" is not a verification.
- **Some changes are atomic, and the consistency tests are why.** This rule used to stop
  at the line above, and for any change touching the shared vocabulary it was not
  achievable. `docs.cratemap.test.ts` requires each new module under `crates/*/src/` to
  be named in ARCHITECTURE.md; `ipc.registered.test.ts` requires every command in
  `generate_handler!` to have an `invoke()` caller; `exports.reachable.test.ts` requires
  every export in `ui/src/lib` to be referenced outside its own module;
  `empty.dom.test.tsx` asserts set equality between the components on disk and its own
  table; `docs.claudemd.test.ts` and `docs.readme.test.ts` read the surface count back out
  of this file and the README; `docs-consistency.test.ts` requires the six status notices
  to name one version. Each pair they bind has to move in one commit or the tree is red
  between them.

  That web is the design working rather than failing — it is the same idea as
  `tervin-core` depending on nothing, pointed at the documents. **The cost is real and is
  now written down: a change touching the vocabulary and the documents together cannot be
  split, and pretending otherwise produces a series of commits that do not build.** Split
  what genuinely separates, keep the rest atomic, and say in the message which tests bound
  it. A commit nobody can check out is worse than a large one they can.

## Interface rules

The system is **shadcn/ui on Base UI, with Tailwind v4 and two themes**, light and dark. Spec
048 replaced the old glass design system with it, and phase 8 deleted the old one. A component
never branches on which theme is on; only tokens do. `applyTheme` in `lib/store.ts` puts
`dark` on the root and `ui/src/design/theme.css` answers it, and no redrawn file writes a
colour: `no_colour_is_written_outside_the_theme_file` in `design/tailwind-usage.test.ts` holds
that over the files `redrawn.ts` lists. The terminal palettes, the two terminal surfaces and the
search-match colours in `design/themes.ts`, and xterm's 256-colour table in `terminal/wellc.ts`,
are colours that test does not read. `theme.test.ts` holds every value of `theme.css` to the design
pack's `specs/048-redesign-shadcn/design/tervin-theme.css`.

**The terminal is its own surface, and in the dark theme it is the darkest.** It has five
tokens of its own, `--terminal` and its ink, muted ink, border and card, and a pane, a command
card and the diff view sit on them rather than on the chrome's.
`the_terminal_is_the_darkest_colour_the_dark_theme_writes` in `theme.test.ts` measures every dark
token against it, compositing a translucent one over the page first. Under the light theme the
terminal is light, unless Settings says Always dark, which puts `terminal-dark` on the root and
gives the terminal the dark theme's five tokens. There is one terminal surface per theme; the
old system's second, darker ground for the alternate screen went with it.

**The attention colour means "waiting on you" and nothing else.** `--attention` is a neon
magenta, and `the_attention_colour_is_read_by_the_waiting_components_and_no_other_file` in
`design/tailwind-usage.test.ts` names the files that may read it: the waiting slot, the
approval card and sheet, the state glyph, the pane header, the tab strip, the Agents surface's
waiting cards and the dashed ring on a pane that wants you. Every one puts a glyph and a word
beside it.

**Glow marks something running, and nothing else.** `--live-border`, `--live-glow` and
`--live-filter` are read only under `data-[live]` or a `[data-live]` selector,
`the_live_tokens_are_read_only_under_a_live_selector` fails on any other reader, and the light
theme sets the glow and the filter to `none`. No file blurs a backdrop and the one gradient is
the mark's (`nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo`). A loop runs
only on something live and between one and two seconds, and nothing that runs once is longer
than 400ms: `a_class_starts_a_loop_only_on_something_live` and
`nothing_that_runs_once_is_timed_longer_than_the_ceiling` in `motion.test.ts`.

**Readouts are off by default and may hide only a readout.** Settings, Readouts, has seven
switches, token use, cost, machine load, tool versions, and a pane's Python environment, Node
version and Kubernetes context (#1010), and all seven start off. They never
take anything waiting on you, a fault, a live region or a control. A lost daemon is the problem
row's at the sidebar's foot, which no switch reaches:
`a_lost_supervisor_is_a_problem_and_never_an_exit` mounts the shell and reads the sentence. The
two live regions are mounted by the shell rather than by a readout:
`a_waiting_agent_is_announced_and_not_only_drawn` and
`a_command_finished_elsewhere_is_still_announced`, all three in `shell/shell.dom.test.tsx`, and
`keeps_the_agent_and_the_pending_key_prefix_while_quiet` in `app.panefacts.dom.test.tsx`. A new
field is shown unless it is argued onto the readout list.

**One geometry, and it is shadcn's.** One radius, `--radius` at 10px, with every rung Tailwind
offers derived from it; `the_radius_is_one_value` in `theme.test.ts` fails on a second length.
The control heights are the stock components' own. Text is Inter at 14px, no text in the chrome
is below 12px except the sites `design/type-floor.test.ts` names (it fails on a new one and on a
stale one), and the terminal defaults to JetBrains Mono at 13px.

**The component vocabulary is `ui/src/components/ui/` and `ui/src/design/tervin/`.** The first
is stock shadcn/ui on Base UI, vendored, with the edits `docs/COMPONENTS.md` lists; the second
is Tervin's own, the waiting slot, the state glyph, the approval card, the command card, the
diff view and the presentational parts of each surface. A surface's hook stays in its
`ui/src/surfaces/` folder and its markup goes in `design/tervin`, because Tailwind reads that
folder. `tailwind_reads_the_redrawn_folders_and_no_other` keeps Tailwind inside the list
`redrawn.ts` holds, and `nothing_of_the_old_system_remains` fails on any old token, Glow
import, blur or gradient anywhere in `ui/src`.

Full system in [docs/DESIGN.md](docs/DESIGN.md), which is the reference. Much of it is
machine-checked: `ui/src/design/design-doc.test.ts` reads every token, the type sizes, the
radius, the layout widths, the motion table and its ceiling, the focus ring, the keyboard
table and the mark back out of `theme.css`, `tervin/app.css`, `keymap.ts`, `App.tsx`,
`tauri.conf.json` and the components, and fails when either side moves. **Not all of it, and
the document says which parts.** Read "What that does not cover" there before treating a
number as settled. Correcting code to match an unchecked number is how an illustration becomes
a spec with nothing failing.
The instant rejects, in the brief's words:

> No emoji, no chat bubbles, no icons in coloured circles · No glass and no decorative
> gradients; glow is only for something running · Never show state by colour alone; pair it
> with a glyph, shape, or word · No looping animation unless something is running · No
> progress bars with a made-up end point; show a count instead · Never "magical",
> "seamless", or "AI-powered" · If Tervin can see something but cannot stop it, say
> "observed", never "approved"

Copy is precise, candid, calm, technical. "Agent is waiting for approval", not "AI
needs your attention!". "23 passed, 1 failed", not "Almost there!". Never *magical*,
*revolutionary*, *supercharge*, *seamless*, *AI-powered*. Never imply certainty an
agent does not have — show plan, command, files, diff, test result, evidence.

## Status

v2.2.0 was the last published release. **Phase 3 of the v3 build landed the work model on 2026-09-18**: `tervin-work` is the eleventh crate, the board, Specs and Runs are built, a Task can be launched into its own worktree, and a verdict has three endings. The board's SQLite file is separate from the workspace's and is at schema 26. The repository is private and built from source:
this tree builds v2.2.0 with `pnpm app:build`, and the `curl` installer, Homebrew and the
`.dmg` were removed on 2026-09-01; the npm channel had gone at 2.0.0. The number is not a
stability promise: local data formats are still not stable and the SQLite schema gains
columns as features land. macOS is the only exercised platform, and Linux and Windows are
not claimed. **Phase 8 of spec 048 removed the old design system on 2026-11-15**: the Glow,
Graphite and Paper chromes, their stylesheet and the Glow component folder are gone, and the
interface is shadcn/ui on Base UI with two themes. The twelve `pnpm screens` scenarios were identical to the pixel before and after,
apart from the pixels a turning spinner changes between any two runs.

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — the crate graph and the decisions that were hard to get right
- [docs/DESIGN.md](docs/DESIGN.md): the two themes and every token, the terminal's surface, the attention colour, type, layout, motion, and what the interface may not do
- [docs/COMPONENTS.md](docs/COMPONENTS.md) — the stock components and the edits made to them, Tervin's own components with the states each draws, and the shell
- [docs/INDICATION.md](docs/INDICATION.md) — what the interface may say about work in progress, and why the progress rule above has no bar behind it
- [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md) — what a screen reader and a keyboard can reach, what the terminal's canvas publishes instead, and the honest list of what nobody has listened to
- [docs/PERFORMANCE.md](docs/PERFORMANCE.md) — where a launch with several panes open goes, measured against the real app, and which of it is the user's login shell rather than Tervin
- [docs/AGENTS.md](docs/AGENTS.md) — using agents: runtimes, permission status, MCP, handoff
- [docs/AGENT-GUIDE.md](docs/AGENT-GUIDE.md) — written for an agent in a pane: finding `tervin ctl`, waiting, asking for approval, the parity table
- [docs/EXTENSIBILITY.md](docs/EXTENSIBILITY.md) — why there is no plugin API, what the tree already offers instead, and the bar a revisit has to clear
- [docs/EXTENSION-API.md](docs/EXTENSION-API.md): the contract an extension is written against, number 0, held to the code by a test
- [docs/UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md) — why one box never guesses between a command and a prompt, and the form that ships
- [docs/TESTING.md](docs/TESTING.md): what `node scripts/warden.mjs` feeds Warden about this tree, and the six things it deliberately does not claim
- [CONTRIBUTING.md](CONTRIBUTING.md) — the honesty rule and the testing standard
- [SECURITY.md](SECURITY.md)
