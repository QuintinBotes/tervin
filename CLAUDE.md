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
pnpm app                 # dev app, hot reload (tauri dev)
pnpm app:build           # .app and .dmg

# Optional, and worth doing before a session of Rust edits: the pseudo-terminals move
# into a process the watcher's restart cannot take with it. The window still restarts
# on every Rust edit; the shells in its panes no longer die with it. Needs a `tervin`
# on your PATH, and it is that binary's protocol version the app then has to match.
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

Builds with Rust 1.82, the MSRV `Cargo.toml` declares, and Node 20+; verified on Rust
1.97.1 and Node 22, which is what CI runs. Unix-like OS, and macOS is the only tested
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

Eleven Rust crates and one React app. The dependency direction is strictly one-way: no
crate below `tervin-app` knows about the UI, and no crate knows which agent is
running except the adapter for it.

```
crates/tervin-core        ids, the event vocabulary, capabilities, risk, paths, binaries, tasks, work
crates/terminal-core      PTY, OSC/CSI scanning, alternate screen, the daemon and its protocol
crates/shell-integration  zsh/bash/fish/pwsh hooks, alias expansion, injection, completion
crates/block-engine       commands → Blocks, diagnostics, tests, triggers, .tervin/, SQLite
crates/git-service        porcelain v2, hunk-level diffs and apply, Thread worktrees
crates/file-index         gitignore-aware walk, fzf-style fuzzy matching
crates/session-manager    shells, terminal profiles, SSH, tmux
crates/rules-engine       risk classification, policy, approvals, audit, the Guided sentence
crates/tervin-work        specs, tasks, the transition table, the board's columns, roles, gates, verdicts
crates/agent-runtime      the AgentRuntime interface and every adapter
crates/tervin-app         Tauri host, IPC, application state, macOS, the CLI, ctl, tmux -CC
ui/                       React 19 + xterm.js workspace
ui/src/shell              the frame: the sidebar, the More menu, the problem row, the live regions, the toast host
ui/src/surfaces           one folder per surface: its components, its hook and its tests
ui/src/terminal           the well's own modules: the Block card registry and what it draws
ui/src/design/glow        the component library every surface not yet redrawn is composed from
ui/src/components/ui      shadcn/ui on Base UI, vendored: what a redrawn folder is composed from
ui/src/design/tervin      the redesign's own components: the waiting slot and the state glyph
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
of those: it is what is drawn *inside* the well, on elements xterm.js owns, so nothing in it
is a surface and nothing in it is chrome. `ui/src/design/glow` is the
vocabulary the surfaces are built out of until spec 048 redraws them, and the last two rows
are what replaces it: `ui/src/design/redrawn.ts` lists the folders already redrawn, which
are `components/ui`, `design/tervin` and `shell`. `docs.cratemap.test.ts` holds the crate rows against
`docs/ARCHITECTURE.md` and reads none of the `ui` ones, which its own header says is
deliberate: they are not crates, and the two documents describe the UI at different
resolutions.

`.tervin/` is the project's own committed directory of workflows, notebooks, saved
commands, launch configurations and specs. `block-engine` parses it and can do nothing
else with it: `no_route_here_writes_or_runs_anything` fails the build if a write or a
process route appears in `workspace_dir.rs`, `workflow.rs`, `notebook.rs` or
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
  which is what makes the temptation real.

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
  each exception; the other two are `UnbuiltSurface`, which is what the one unwritten
  surface is drawn with, and `BoardSurface`, which was the surface every launch opened on
  and has stayed in the first chunk since `store.ts` moved the launch to the Terminal,
  because nobody has measured the launch with it split out. Both are *inside* the
  boundary and conditional, which is the half the Terminal's exception is not about: what
  the Terminal buys by sitting outside is a pane that is never unmounted. Review, History,
  Diagnostics, Settings and Agents are the five lazy ones. The three surfaces spec 048
  folded into another are lazy one level down: `BoardSurface` fetches `SpecsSurface` when
  its Specs view is opened, and `HistorySurface` fetches `RunsSurface` and `LedgerSurface`
  when theirs are, so a view nobody opens costs the launch nothing and Board's own place
  in the entry chunk is unchanged.
- **There are eight surfaces and exactly one list of them.** `SURFACES` is exported from
  `App.tsx`, and the sidebar, the More menu, the command palette, the keymap's dispatch
  and every test that enumerates surfaces read it rather than declaring their own. This is
  a defect that already happened: the palette built its Surface rows from a literal of its
  own, the copy fell a member behind, and History was the one surface a search could not
  find, while being bound to a chord, drawn in the nav and named in the keymap's action
  table. Two lists cannot disagree if there is one.

  **Four carry `primary: true`, which is where in the sidebar a surface is drawn rather
  than a second list.** Terminal, Board, Agents and Review are rows of their own, on ⌘1 to
  ⌘4; History, Diagnostics and Settings are in the More menu at the sidebar's foot, with
  an action each and no default chord. The sidebar is the only navigation in the frame:
  the top bar went in spec 048 phase 2, and its tab row before it on 2026-11-14.
  `marks_the_place_you_are_on_exactly_once_with_more_open_or_closed` in
  `shell/shell.dom.test.tsx` walks every reachable surface with More open and closed,
  because a place you are standing on is marked once wherever it is drawn.
  **Twelve became eight in spec 048, and what the four did is still drawn.** Specs is a
  view of Board (`boardView` in `store.ts`), Runs and the Ledger are views of History
  (`historyView`), each mounting the component it was as a surface, and Overview is
  removed. Debug was renamed Diagnostics, and `RENAMED_ACTIONS` in `lib/keymap.ts` carries
  a stored override for `surface.debug` across; an override for a surface that left stays
  an orphan, where Settings lists it.
  **A launch opens on the Terminal**, which is `store.ts`'s default and is every launch
  rather than a first one, since no surface is persisted.
  **Three files write surface ids a second time, and each of the three is bound back to
  the one list.** `lib/keymap.ts`'s action table writes the seven that can be reached and
  cannot avoid it, because `App.tsx` imports that module and the reverse would be a cycle;
  `every_surface_in_the_one_list_has_an_action_and_a_status_and_no_other_id_does` in
  `app.keybindings.dom.test.tsx` sees both files and fails when they disagree.
  `shell/nav-icons.ts` writes all eight as the keys of the glyph table, and what binds it
  is a type rather than a test: the table is a `Record<Surface, LucideIcon>`, so a surface
  with no glyph fails to compile. `components/UnbuiltSurface.tsx`'s `UNBUILT` writes the
  one that has nothing behind it, and `empty.dom.test.tsx` fails both ways on it: on an id
  `SURFACES` does not hold, which nothing would ever reach, and on one `App.tsx` renders a
  surface for anyway, which would draw the absence over something built. **One is not
  built yet and is hidden until it is**, Usage, which was Insights. It carries
  `hidden: true`, the owner's decision: no sidebar row, no palette row and no keymap
  action reaches it, so nothing offers a place that is not there. That is a different
  answer from the one this paragraph used to give, which was to draw the unbuilt surface
  in the navigation and have it say so on its own face, and it is still not a silent
  disabled control, because nothing is drawn to be disabled. Its sentence stays in
  `UNBUILT`, naming the specification, so building it is a component and the removal of
  one flag. Seven are built and reachable.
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
  of this rule, "Enter fills the pane and does not run", is still what every picker's own
  footer says and still what `writeToPane` does. The exception is not that some surfaces are
  trusted: it is that a picker's safeguard is *reading the line at your prompt*, and where
  the thing cannot be read there, the consent moves earlier and covers everything that will
  be sent. Exactly one does that, and a second needs an argument this good:
  `ui/src/lib/steprunner.ts`, a workflow or notebook sequence whose every line is listed
  before it runs, rendered by the host. **Phase 3 added none**, which is worth saying because it
  built a board that launches agents: a launch composes a `LaunchConfig` and never writes to a
  pane, so it is not on this path at all. `steprunner` appends the carriage return; nothing
  else in `ui/src` does. A second exception existed until 2026-09-02, the remote
  shell-integration installer, and it went with the installer; judge a new surface by the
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

The design system is **Glow**, and Paper and Graphite are the flat chromes beside it. Glow
is the near-black glass chrome the v3 design is drawn in and the one a new workspace starts
on; Graphite is dark and Paper is light, and all three carry the rule DESIGN.md is still
named for, Paper Chrome: the terminal well is its own surface with its own ink, and chrome
is furniture around it. A component never branches on which is on; only tokens do, which
`ui/src/app.chromeswitch.dom.test.tsx` holds by proving a switch writes custom properties on
the root and touches no class and no inline style.

**Glow's glass, gradient and glow are a superset of the chrome tokens, not a set of its
own**, and the flat chromes fill every one of them with a flat answer: glass is the panel,
because nothing is behind it to blur; gradient is the accent, because a flat chrome has one
accent; the glows are `none`, because a flat chrome never glows. A token that some chromes
have and others do not is a branch waiting to be written.

**There are two wells, and the second one is the floor.** `--tervin-well` is what a shell
draws into; `--tervin-well-alt` replaces it on a pane the moment a program claims the
alternate screen, and *that* is the darkest colour any chrome writes, strictly, with
no exceptions, which `chrome.test.ts` holds by compositing a translucent token over its
own chrome's page before measuring it. The floor has one reader that is not a pane, and
the diff view sits on the same value, the design's choice: `Components.dc.html` draws the
diff container on its own `--wellalt`, and the argument is that a diff is somebody's source
read the way a full-screen program's grid is read. This sentence used to read "the well is
always the darkest surface on screen" and it was overturned deliberately: the product was
painting the alt-screen value all the time, so it had nowhere darker to go and `vim`
arrived on the same rectangle the prompt had been on. Under Graphite the ordinary well
now sits *above* `panel`, and under Glow it sits above the page. That is the trade, and
DESIGN.md argues it where the table is.

**Quiet chrome is on by default and may hide only a readout.** `appearance.quietChrome`
takes the token line and the daemon dot out of the sidebar's foot, and the tool
versions, the model, the cost, the disclosure level and the machine load out of the focused
pane's header. It never takes anything waiting on you, anything amber or red, a live region or a
control. A lost daemon is the problem row's and not the dot's, so the setting cannot reach
it: `a_lost_supervisor_is_a_problem_and_never_an_exit` mounts the shell quiet and reads the
sentence. The two live regions are mounted by the shell rather than by a readout:
`a_waiting_agent_is_announced_and_not_only_drawn` and
`a_command_finished_elsewhere_is_still_announced`, all three in
`shell/shell.dom.test.tsx`, and
`keeps_the_agent_and_the_pending_key_prefix_while_quiet` in
`app.panefacts.dom.test.tsx`. A new field in either place is shown unless it is argued onto
that list.
**Gradient and glow encode state and focus only.** An idle, unselected, not-running element
carries neither, and glass is honest about where it shows: blur over a flat background is
invisible, so the material reads on overlays, modals, the palette, the toasts and anything
over the terminal well.
`a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` in `chrome.test.ts`
holds it over the stylesheets as text, by selector rather than by whether the value exists.

**One geometry, and the three chromes share it.** Six control heights, `--h-20` through
`--h-56`, and five corners, 6 for a chip, 8 for a button, 10 for a card, 12 for a panel and
16 for a modal, each written once by every chrome as a `--tervin-radius-*` and read through
`base.css`. There is no per-chrome override of either, and there is no size name: a rung is
its own pixel count, because `--radius-sm` next to `--radius-md` said which was bigger and
never which surface it was for. `defines_six_rungs_shared_by_the_three_chromes_and_no_others`
and `reads_a_rung_for_every_height_but_the_nine_that_are_not_control_heights` in
`components.test.ts` fail on a height written anywhere in `ui/src` outside the six and the
enumerated graphics, `reads_a_role_token_for_every_corner_but_the_graphics_that_are_not_surfaces`
does the same for corners, and `token-values.test.ts` pins the corners to what `applyChrome`
writes, following each `var()` chain to the literal at its end. Only the corners: the six
heights are `components.test.ts`'s alone, because `--h-20` through `--h-56` are `base.css`'s
own and no chrome writes one of them.

**The component vocabulary of every surface not yet redrawn is `ui/src/design/glow/`**,
twelve primitives and nine composites, each with a dom test asserting every state the design
draws for it. The top bar and the rail were the eleventh and twelfth composites and were
deleted with the frame they drew, in spec 048 phase 2; DiffView was the tenth and was redrawn
in `ui/src/design/tervin/` in phase 5. **A redrawn folder is built out of
`ui/src/components/ui/` instead**, shadcn/ui on Base UI with Tailwind v4, and the two
systems sit side by side until phase 8 of that spec removes Glow.
`tailwind_reads_the_redrawn_folders_and_no_other` in `design/tailwind-usage.test.ts` keeps
the new one inside the folders `redrawn.ts` lists, and the same file holds that the
attention colour, `--attention`, is read only by the components that say something is
waiting on you. The surface vocabulary in `ui/src/surfaces/specs/Surface.tsx` is
what it replaces, and it is retired one reader at a time as phase 2c re-composes them, which
is why both sets are in the tree and why `docs/COMPONENTS.md` documents both. Phase 3 moved
the two that are left out of `components/` and into the one surface that draws them.

Full system in [docs/DESIGN.md](docs/DESIGN.md), which is the authority. Much of it is
machine-checked: `ui/src/design/design-doc.test.ts` reads the scales, the rungs, the
chrome heights, the fixed surface dimensions, the materials, the motion table with its
400ms ceiling and every hex in the colour table back out of `base.css`, `themes.ts`,
`keymap.ts` and `App.tsx`, and fails when either side moves. `motion.test.ts` is the
other half of the motion claim and reads the stylesheets rather than the document:
`nothing_that_runs_once_is_timed_longer_than_the_ceiling` and
`a_loop_runs_only_on_something_live` are what make a loop under a live-state selector the
only loop the product may draw. **Not all of it, and the document says which parts.** Read
"What that does not cover" there before treating a number as settled. The contrast
ratios, the glyph advances and the Layout section's pixel widths are checked elsewhere
or, in a few cases, by nobody: those are written as approximations because they are
argument rather than specification. Correcting code to match an unchecked number is how
an illustration becomes a spec with nothing failing.
The instant rejects:

> **Emoji** · Chat bubbles · Icons in coloured circles as decoration (a stat chip badge is
> tinted, and glows only while its count is live) · Ambient gradient or glow on anything
> idle · Looping animation on anything not live · Colour as the only statement of a state ·
> Fake feature parity · Silent disabled controls · Body text below 12px · A progress bar
> whose denominator is not the criteria you wrote · Gradient on text (the one
> accent-as-text exception is cyan on file paths)

The first three used to be *Gradients*, *Glassmorphism* and *Glowing orbs*, flat. The v3
design replaced the ban with the rule above, which is narrower rather than looser and is
the one a test can hold: a census of `linear-gradient` could say a value exists and never
say whether the element carrying it was running.

Copy is precise, candid, calm, technical. "Agent is waiting for approval", not "AI
needs your attention!". "23 passed, 1 failed", not "Almost there!". Never *magical*,
*revolutionary*, *supercharge*, *seamless*, *AI-powered*. Never imply certainty an
agent does not have — show plan, command, files, diff, test result, evidence.

## Status

v2.2.0 was the last published release. **Phase 3 of the v3 build landed the work model on 2026-09-18**: `tervin-work` is the eleventh crate, the board, Specs and Runs are built, a Task can be launched into its own worktree, and a verdict has three endings. The board's SQLite file is separate from the workspace's and is at schema 5. The repository is private and built from source:
this tree builds v2.2.0 with `pnpm app:build`, and the `curl` installer, Homebrew and the
`.dmg` were removed on 2026-09-01; the npm channel had gone at 2.0.0. The number is not a
stability promise: local data formats are still not stable and the SQLite schema gains
columns as features land. macOS is the only exercised platform, and Linux and Windows are
not claimed.

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — the crate graph and the decisions that were hard to get right
- [docs/DESIGN.md](docs/DESIGN.md): Paper Chrome, the three chromes' tokens, the scales, the geometry, and what the interface may not do
- [docs/COMPONENTS.md](docs/COMPONENTS.md) — every component and its pinned geometry, including the ones the design brief never names
- [docs/INDICATION.md](docs/INDICATION.md) — what the interface may say about work in progress, and why the progress rule above has no bar behind it
- [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md) — what a screen reader and a keyboard can reach, what the terminal's canvas publishes instead, and the honest list of what nobody has listened to
- [docs/PERFORMANCE.md](docs/PERFORMANCE.md) — where a launch with several panes open goes, measured against the real app, and which of it is the user's login shell rather than Tervin
- [docs/AGENTS.md](docs/AGENTS.md) — using agents: runtimes, permission status, MCP, handoff
- [docs/EXTENSIBILITY.md](docs/EXTENSIBILITY.md) — why there is no plugin API, what the tree already offers instead, and the bar a revisit has to clear
- [docs/UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md) — why one box never guesses between a command and a prompt, and the form that ships
- [docs/TESTING.md](docs/TESTING.md): what `node scripts/warden.mjs` feeds Warden about this tree, and the six things it deliberately does not claim
- [CONTRIBUTING.md](CONTRIBUTING.md) — the honesty rule and the testing standard
- [SECURITY.md](SECURITY.md)
