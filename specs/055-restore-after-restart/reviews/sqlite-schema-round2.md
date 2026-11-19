# 055, sqlite-schema: review round 2

Run 2026-11-19 at `16ba679f`, with `codex exec --sandbox read-only -c model_reasoning_effort=high`
(codex-cli 0.169.0) and the brief `docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round2.txt`.
Everything after the last `tokens used` line, verbatim.

--------
workdir: /Users/quintinbotes/Projects/tervin-restore
model: gpt-6.2-sol
provider: openai
approval: never
sandbox: read-only
reasoning effort: high
reasoning summaries: none
session id: 01a1f31d-c7c2-77b2-8695-1fdf9a0a0eec
--------
user
This review is a safeguard the owner of this repository wrote for their own project. CLAUDE.md
requires a written plan and a review before the SQLite schema in block-engine changes, so that a
change to what the workspace database stores, and how, is checked before any code exists. The
feature under review is the owner's own: spec 055, restore after a restart. You are reviewing,
read-only, a design in the repository in the current directory. Change no file. This is a design
and correctness review before code is written.

This is round 2 of at most three. Round 1 ran on 2026-11-19 with
docs/superpowers/plans/2026-11-17-055-review-brief-sqlite-schema.txt and said NO-GO; its record is
specs/055-restore-after-restart/reviews/sqlite-schema-round1.md. The owner's rule for converging is
to take a feature out rather than add mechanism, so several answers narrow what spec 055 claims
instead of adding machinery. Judge each answer against what the documents now claim.

Read the head of branch spec-055-restore-after-restart; every line cited here is its line. Read
CLAUDE.md first (the honesty rule). Then:
- specs/055-restore-after-restart/plan.md lines 18-29 (round 1 findings S1-S4 and their answers),
  55-69 (what 055 no longer does), 165-194 (section 5, the schema) and 117-163 (section 4, the
  seal, for the store API's callers). Lines 151-153 say what switching restore off deletes.
- specs/055-restore-after-restart/spec.md lines 79-92 (US3, especially AS6), 158-159 (FR-006,
  FR-007) and 182-201 (Not claimed).
- crates/block-engine/src/store.rs lines 20-79 (SCHEMA_VERSION, ADOPTED_VERSION, UPGRADES and the
  doctrine above them), 138-160 (Store::open), 186-200 (the future-schema refusal), 251-285
  (configure), 286-300 and 596-636 (migrate: the IMMEDIATE transaction, the additive batch with the
  existing triggers runs_refuse_update and runs_refuse_delete, the stamp and the commit), 678-
  (reindex_annotations, which runs on every open), 480-489 (pane_scrollback), 2258-2354 (today's
  scrollback functions; the old write is INSERT OR REPLACE at 2285), 5353 (the adoption shape
  test), 5559 (no_upgrade_step_is_numbered_above_the_schema_version) and 6076- (the scrollback
  tests).
- crates/tervin-app/src/state.rs lines 1202-1206 (the startup prune) and
  crates/tervin-app/src/mcp_server.rs line 649 (a second process that opens the same file).
- ui/src/lib/store.ts lines 5436-5443 (the off branch of saveSession, which runs on every save
  while restore is off) and 5472-5479 (a failed scrollback save is discarded).

THE REVISED DESIGN, IN SHORT (plan.md section 5 is the authority):
1. No version bump. SCHEMA_VERSION stays 2 and UPGRADES stays empty.
2. In the additive batch inside migrate's IMMEDIATE transaction: CREATE TABLE IF NOT EXISTS
   pane_scrollback_sealed (pane_key TEXT PRIMARY KEY, saved_at TEXT NOT NULL, program TEXT, cwd
   TEXT, nonce BLOB NOT NULL, sealed BLOB NOT NULL); an index on saved_at; and CREATE TRIGGER IF
   NOT EXISTS pane_scrollback_retired BEFORE INSERT ON pane_scrollback BEGIN SELECT RAISE(ABORT,
   '...'); END. No key id column: the key has one fixed Keychain account (plan.md 123-136).
3. After the batch, in the same transaction, on every open: DELETE FROM pane_scrollback. A no-op
   once the table is empty, after the precedent of reindex_annotations.
4. No secure_delete, no VACUUM, no checkpoint verification, no cleanup-pending flag, and no record
   of which panes lost a row. In their place the claim is narrowed: earlier plaintext rows are
   deleted and no build can add one; their bytes are not claimed gone from free pages or the WAL;
   VACUUM with Tervin closed removes them; Settings and SECURITY.md say so; a pane says only that it
   is a new shell.
5. Store API: save_sealed_scrollback, load_sealed_scrollback (with today's program filter),
   any_sealed_scrollback, retain_sealed_scrollback, prune_sealed_scrollback. The plaintext save,
   load, retain and prune are removed; the startup prune moves to the sealed table.
6. Tests named in plan.md lines 192-194 and tasks.md T012, on real files with a second connection.

ROUND 1 FINDINGS. For each, answer CLOSED or OPEN against the revised design. OPEN needs a
concrete input: a database file in a stated state, a sequence of opens by named builds, a
statement, and what follows from it in the revised design as written.
- S1 (P1): plaintext a prune freed before the upgrade survives on the freelist. Answer: narrowed;
  plan.md line 26.
- S2 (P1): a committed stamp with a failed TRUNCATE checkpoint leaves plaintext in the WAL and the
  next open skips the step. Answer: narrowed, and there is no stamp or step; plan.md line 27.
- S3 (P1): an already-open schema-2 app writes plaintext after the upgrade. Answer: changed, the
  trigger, which also stands in for the version bump; plan.md line 28.
- S4 (P2): a migrated pane loses the reason its output is missing. Answer: narrowed; plan.md line
  29.

QUESTIONS:
1. Does the trigger abort the statement a schema-2 build actually runs (INSERT OR REPLACE INTO
   pane_scrollback, store.rs:2285), on a connection that was opened before this build installed
   the trigger, and on one opened after? Name any write path into pane_scrollback that does not
   pass through an INSERT.
2. With the trigger in the file, does anything still need the version bump round 1 kept? A
   schema-2 build opening the file runs its own batch: does anything in it remove, replace or
   fail on the new table, index or trigger?
3. Is a DELETE inside migrate on every open correct under the busy timeout and the IMMEDIATE
   transaction, including when tervin mcp (mcp_server.rs:649) opens the file at the same time?
4. Does the adoption argument at store.rs:41-57 and the shape test at 5353 still hold with a new
   trigger in the batch, for a fresh file and a file adopted from the schema-1 fixture?
5. Does the narrowed claim in spec.md US3 AS6 and Not claimed say no more than the design does?
   Name a sentence a person could read as a stronger promise.
6. Is anything else in block-engine or tervin-app reading or writing pane_scrollback that the
   design misses?

A P1 or a P2 must name a concrete input and what follows from it in the design as written. Only
an OPEN round 1 finding, or a new P1 or P2, with a concrete input blocks GO. Anything without
one is a P3, which is recorded and does not block. End with GO or NO-GO for starting code on this
design and, for NO-GO, the smallest change that would make it GO.

warning: `--dangerously-bypass-hook-trust` is enabled. Enabled hooks may run without review for this invocation.
warning: `--dangerously-bypass-hook-trust` is enabled. Enabled hooks may run without review for this invocation.
hook: SessionStart
hook: SessionStart Completed
hook: UserPromptSubmit
hook: UserPromptSubmit
hook: UserPromptSubmit Completed
hook: UserPromptSubmit Completed
codex
I’ll read the repository’s honesty rule first, then check the revised design against the named branch and run read-only SQLite probes for the trigger behavior.
hook: PreToolUse
hook: PreToolUse Completed
exec
/bin/zsh -lc 'cat CLAUDE.md' in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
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

**Readouts are off by default and may hide only a readout.** Settings, Readouts, has four
switches, token use, cost, machine load and tool versions, and all four start off. They never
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

v2.2.0 was the last published release. **Phase 3 of the v3 build landed the work model on 2026-09-18**: `tervin-work` is the eleventh crate, the board, Specs and Runs are built, a Task can be launched into its own worktree, and a verdict has three endings. The board's SQLite file is separate from the workspace's and is at schema 5. The repository is private and built from source:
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
- [docs/EXTENSIBILITY.md](docs/EXTENSIBILITY.md) — why there is no plugin API, what the tree already offers instead, and the bar a revisit has to clear
- [docs/UNIVERSAL-INPUT.md](docs/UNIVERSAL-INPUT.md) — why one box never guesses between a command and a prompt, and the form that ships
- [docs/TESTING.md](docs/TESTING.md): what `node scripts/warden.mjs` feeds Warden about this tree, and the six things it deliberately does not claim
- [CONTRIBUTING.md](CONTRIBUTING.md) — the honesty rule and the testing standard
- [SECURITY.md](SECURITY.md)

hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc 'git rev-parse HEAD refs/heads/spec-055-restore-after-restart' in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-T4eH9cDh' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-T1hEfYMs' (errno=Operation not permitted)
16ba679f04fed04f2023d86a20a0c72afab14cf1
16ba679f04fed04f2023d86a20a0c72afab14cf1

exec
/bin/zsh -lc 'git show spec-055-restore-after-restart:specs/055-restore-after-restart/reviews/sqlite-schema-round1.md | nl -ba' in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-v3FRksLx' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-U71pSpox' (errno=Operation not permitted)
     1	# 055, the SQLite schema: review round 1
     2	
     3	Run 2026-11-19 at `c4a68bd8` (the branch with `origin/v3-p4-models` at `e902fd54` merged), with
     4	`codex exec --sandbox read-only -c model_reasoning_effort=high` (codex-cli 0.169.0) and the brief
     5	`docs/superpowers/plans/2026-11-17-055-review-brief-sqlite-schema.txt`, prefixed with one line saying
     6	the merge moved no cited line. Everything after the last `tokens used` line, verbatim.
     7	
     8	Keep schema 3. The bump is justified by retiring the plaintext write format. The proposed migration needs a durable cleanup step and a database-level guard against already-open schema-2 writers before coding starts.
     9	
    10	I reviewed `spec-055-restore-after-restart` at `c4a68bd8` read-only. I checked the bundled SQLite source and reproduced the freelist behavior with an in-memory SQLite probe. The WAL conclusions come from source and documentation.
    11	
    12	## Blocking findings
    13	
    14	1. **P1 — Plaintext freed before the upgrade survives it.** Take a schema-2 workspace where `prune_scrollback` deleted a 256 KiB row with `secure_delete` off and SQLite checkpointed the deletion. On schema 3’s first open, `DELETE FROM pane_scrollback` can find zero rows while the old payload remains on the freelist. A successful WAL truncation leaves that main-file residue intact. In the probe, the marker survived the upgrade delete and disappeared after `VACUUM`. Cleanup must cover existing pre-v3 databases even when the old table is empty. [Current prune](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:2344) · [SQLite VACUUM](https://www.sqlite.org/lang_vacuum.html)
    15	
    16	2. **P1 — A committed version stamp can strand plaintext in the WAL.** A schema-2 reader pins a snapshot containing the old row. Schema 3 commits the delete and stamp, then `wal_checkpoint(TRUNCATE)` runs out of time. The pragma can return a SQL result row with `busy = 1`. The old frames remain in the WAL, and the reader can also prevent the zeroed pages from reaching the main file. Killing the upgrader between commit and checkpoint produces the same retry gap. The next open sees version 3 and skips the ordered step. Persist a cleanup-pending flag in the migration transaction, check it on every open, and clear it only after the rebuild and a verified `TRUNCATE` succeed. Surface a pending-cleanup error if either operation fails. [Migration commit](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:622) · [SQLite checkpoint result](https://www.sqlite.org/pragma.html#pragma_wal_checkpoint) · [WAL reader snapshots](https://www.sqlite.org/wal.html#concurrency)
    17	
    18	3. **P1 — An already-open schema-2 app can write plaintext after the upgrade.** Leave that app running with an idle workspace connection. Start schema-3 `tervin mcp` against the same file and let it finish the proposed migration and checkpoint. The old app’s next scrollback save still executes `INSERT OR REPLACE INTO pane_scrollback` and succeeds. `FutureSchema` runs on open, so it never reaches that connection. Install a `BEFORE INSERT` trigger that aborts writes to the retired table in the same transaction as the delete and stamp. That covers the old build’s actual write statement. [Old write](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:2283) · [MCP workspace open](/Users/quintinbotes/Projects/tervin-restore/crates/tervin-app/src/mcp_server.rs:649)
    19	
    20	4. **P2 — A migrated pane loses the reason its output is missing.** If schema-3 `tervin mcp` upgrades a file containing saved output for pane `p` before the window launches, the proposed `load_sealed_scrollback(p, program)` returns the same `None` it returns for a pane that never saved anything. The window cannot give US3’s one-time explanation. Record the deleted pane keys and program metadata in the migration, then let the window consume the notice when it restores the matching pane. [US3 acceptance scenario 6](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:88)
    21	
    22	## Versioning, placement, and adoption
    23	
    24	- **Versioning.** The new table belongs in the additive batch. Retiring an on-disk format requires an ordered data transition, which the batch cannot express. A row-only step qualifies for that reason. With the no-bump alternative, a fresh schema-2 open after schema 3 can write plaintext again. The bump deliberately trades schema-2 access to the entire upgraded workspace file for refusal on reopen. The board has its own file and version. [Upgrade doctrine](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:60) · [Future-schema guard](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:186)
    25	- **Erasure and placement.** Set `PRAGMA main.secure_delete = ON` in `configure`, after the early refusal and before `migrate`. The setting itself changes SQLite’s in-memory state. The bundled full-table delete walks live overflow chains and zeroes the pages it frees. After a completed checkpoint those pages carry no deleted payload, though freelist headers can occupy part of a page. A successful `TRUNCATE` reduces the WAL to zero bytes, and `-shm` holds coordination data and frame indexes. The existing read-write open can still trigger SQLite’s close-time checkpoint on a WAL file, so the refusal guarantee is strongest when stated in terms of Tervin’s own configuration and migration writes. [Open order](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:138) · [SQLite secure delete](https://www.sqlite.org/pragma.html#pragma_secure_delete) · [WAL sidecars and close behavior](https://www.sqlite.org/walformat.html#file_lifecycles)
    26	- **Adoption.** Keeping the empty table and its index preserves the additive argument and the shape test. Install the write guard in the common batch as well, so fresh and adopted databases have the same trigger. Dropping the table could also converge if the fresh schema omitted it and the ordered step handled its absence, but the adoption proof would then depend on that step. [Adoption doctrine](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:41) · [Shape test](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5353)
    27	
    28	## Callers and tests
    29	
    30	- The production paths are the save, load and retain commands and startup pruning. I found no additional export or debug reader of the table. The committed schema-1 ledger fixture contains the old table and index with zero rows. Convert the store scrollback tests, `scrollback_isolation.rs`, and `secure_input_capture.rs` in the API change. Move the UTF-8 tail-trimming assertion to the host, where trimming will run. [Commands](/Users/quintinbotes/Projects/tervin-restore/crates/tervin-app/src/commands.rs:8112) · [Startup prune](/Users/quintinbotes/Projects/tervin-restore/crates/tervin-app/src/state.rs:1202) · [Store tests](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:6078)
    31	- The future-schema tests and current-version assertions already use `SCHEMA_VERSION`. The literal `2` in the migration-wait test is a fixture input. Keep it if the test explicitly covers waiting for a schema-2 writer and then upgrading to 3. The same commit should fix `no_upgrade_step_is_numbered_above_the_schema_version` so it checks that the last step equals `SCHEMA_VERSION`. Its current `previous.max(SCHEMA_VERSION)` check also passes when the last step is too low. Add file-backed regressions for the pre-freed marker, checkpoint retry, and the already-open writer. Inspect the main file and WAL while another connection remains open so close-time cleanup cannot mask a failure. [Version invariant](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5559) · [Migration-wait fixture](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5825)
    32	
    33	**NO-GO.** The smallest revision is to keep schema 3 and the empty legacy table, block legacy inserts atomically, and record both pending cleanup and the affected pane keys in the migration. Require a retryable `VACUUM` and verified WAL truncation before returning the store, then deliver the one-time notice when the window restores each affected pane.

exec
/bin/zsh -lc "git show spec-055-restore-after-restart:specs/055-restore-after-restart/tasks.md | nl -ba | rg -n -C 3 'T012|scrollback|retain'" in /Users/quintinbotes/Projects/tervin-restore
hook: PostToolUse
 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-PrvtRH4b' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-kRuOojKI' (errno=Operation not permitted)
32-    32	
33-    33	## Phase 3: Output is saved while it flows (US2)
34-    34	
35:    35	- [x] T007 [US2] Failing tests in `ui/src/components/terminal-restore-copy.dom.test.tsx`, describe "The checkpoint": `saves_output_written_since_the_last_checkpoint_without_a_layout_change`, `does_not_rewrite_a_pane_that_wrote_nothing_since_the_last_checkpoint`, `saves_nothing_for_a_pane_at_a_password_prompt`. The real pane and the real store's `saveSession`; `scrollback_save` is the boundary. **Watched failing, 2026-11-17:** `checkpointSerialiser is not a function`.
36-    36	- [x] T008 [US2] `outputSinceCheckpoint` and `checkpointSerialiser` in `TerminalPane.tsx`, marked from the spawn's and the attach's output callbacks; `CHECKPOINT_MS = 30_000` and its timer in `ui/src/App.tsx`, running while restore is on. T007 passes. **Not held by a test:** the timer line itself; `checkpointSerialiser` and `saveSession` are.
37-    37	- [ ] T009 [US2] [BLOCKED: needs the real window and a `kill -9` of it; a session that drives the real window, or the owner, runs it. No review gates it] An unclean exit, observed: in the real window, print a marker in a pane, wait past 30 s with no layout change, `kill -9` the app (no `pagehide`, no hide event), relaunch, and see the marker. **Not run.**
38-    38	- [ ] T010 [BLOCKED: needs a release build (`pnpm app:build`) on the owner's machine; the owner, or a session given time for a release build, runs it. No review gates it] Measure how long `serialisePane` takes for a full 2,000-line pane in the release build on this machine, and write the figure into plan.md beside FR-005. **Not done**; the checkpoint's cost on the window's thread is unmeasured until then.
--
43-    43	
44-    44	Revised 2026-11-19 after round 1 (plan.md §4 to §6, findings S1 to S4 and K1 to K6). Round 1's mint-on-missing, key deletion, key id in `kv`, schema 3 with its step, `secure_delete` and checkpoint are gone from these tasks.
45-    45	
46:    46	- [ ] T011 [US3] [BLOCKED: Keychain review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-keychain-round2.txt`; the coordinating session runs it] `crates/tervin-app/src/scrollback_seal.rs` (plan.md §4.1 to §4.3): one `Mutex<SealState>` per run (Unknown, Ready, Unavailable) shared by loads and saves; one item, service `dev.tervin.app.scrollback`, account `restore-key`, in the login keychain named by `kSecUseKeychain` on the add and `kSecMatchSearchList` on the read; a mint only when not found and `any_sealed_scrollback()` is false, by `SecItemAdd`, with `errSecDuplicateItem` read once more; every other outcome Unavailable for the run, with `SecCopyErrorMessageString`'s words, and nothing deleted; AES-256-GCM through `ring` with plan.md §4.3's associated data; the raw key buffer cleared with `zeroize`; the UTF-8 tail trim moved here from the store; `save_scrollback` (`commands.rs:8112-8136`) seals after its password-prompt refusal. `objc2-security` (features `SecBase`, `SecItem`, `SecKeychain`), `ring` and `zeroize` made direct dependencies and `cargo deny check` run; the module named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). Tests first, against a throwaway file keychain made with `/usr/bin/security create-keychain` and opened with `SecKeychain::open`: `the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext` (a marker handed to `save_scrollback`, no command run, loaded back, then the file and its `-wal` read as bytes with the connection open), `a_row_moved_to_another_pane_does_not_open`, `a_row_saved_for_one_program_does_not_open_for_another_whose_bytes_concatenate_the_same`, `a_key_that_is_not_found_while_rows_exist_keeps_them_and_saves_nothing_this_run`, `a_refused_key_keeps_the_rows_and_saves_nothing_this_run`, `two_first_saves_mint_one_key`, `a_second_process_minting_at_once_reads_the_first_ones_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`, and the tail trim's UTF-8 assertion moved from `block-engine`.
47:    47	- [ ] T012 [US3] [BLOCKED: schema review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round2.txt`; the coordinating session runs it] plan.md §5: in `Store::migrate`'s batch, `pane_scrollback_sealed`, its `saved_at` index and the trigger `pane_scrollback_retired`; after the batch, in the same transaction, `DELETE FROM pane_scrollback` on every open; `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The sealed store API (`save_sealed_scrollback`, `load_sealed_scrollback` with the program filter, `any_sealed_scrollback`, `retain_sealed_scrollback`, `prune_sealed_scrollback`); the plaintext save, load, retain and prune removed; `state.rs:1202-1206` prunes the sealed table. In the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` moved to the sealed API. Tests first, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`; `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` still passes unchanged.
48-    48	- [ ] T013 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] In T011's commit (plan.md §4.6): `SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true, scoped to the restore copy, including that output saved before the seal was deleted as rows and its bytes can remain until reused or `VACUUM`.
49:    49	- [ ] T020 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] The output key (plan.md §6, FR-013): `SavedPane.outputKey`, written by `buildSnapshot` as `restoreKey ?? id`, read by `parseSnapshot` as a nonempty string, inherited by `planRestore`, saved under and retained by `saveSession`; a key two panes would share kept by the first; `outputKey` classified `dropped` in `COMMITTED_PANE_FIELDS`. Tests first: `a_restored_pane_saves_under_the_key_its_output_came_from` and `a_key_two_panes_would_share_is_kept_by_the_first` in `ui/src/lib/session.test.ts`; `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `ui/src/components/terminal-restore-copy.dom.test.tsx`; `outputKey` added to the fixtures of `every_saved_pane_field_is_classified_for_a_committed_file` and `every_forbidden_field_is_named_even_when_its_value_would_not_parse` in `ui/src/lib/layouts.test.ts`. Window only, and it may land before T011: until the seal, it only changes which key a plaintext row is saved under.
50:    50	- [ ] T021 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] Settings' restore row (`ui/src/surfaces/settings/appearance.tsx`): while the key is unavailable this run, the refusal sentence from `scrollback_save` or `scrollback_load`; with restore off, the sentence that the key stays in the login keychain and how to delete it; the sentence about output saved before the seal; and which Threads are resumed (plan.md §7.4). Dom tests in `ui/src/surfaces/settings/settings.scrollback.dom.test.tsx`, each sentence asserted word for word.
51-    51	
52-    52	---
53-    53	
--
55-    55	
56-    56	Revised 2026-11-19 after round 1 (plan.md §7 and §8, findings I1 to I8): Claude Code Threads from `launch_thread` only, idle only, eligibility on the Thread row, no snapshot list, no boot time.
57-    57	
58:    58	- [ ] T014 [US4] [BLOCKED: IPC review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-ipc-round2.txt`; the coordinating session runs it] `scrollback_load` answers `{ body, saved_at, unreadable }` (plan.md §8): the program filter kept, `saved_at` returned whether or not the row opened, `unreadable` set only for a row that exists and was not opened. Changed together: the Rust response (`commands.rs:8141-8153`), `api.ts:3090-3091`, the reader (`TerminalPane.tsx:3973-3990`), the fixtures and both e2e calls (`tests/e2e/persistence.e2e.ts:167`, `:441`). The pane names the row's own saved time and draws `unreadable` once. Needs T011 and T012 for `unreadable` to have a source.
59-    59	- [ ] T015 [US5] [BLOCKED: IPC review round 2 GO, brief as T014; the coordinating session runs it] What a launch records (plan.md §7.1): `Thread.launch: Option<LaunchRecord>`, serde default; `register_launched_thread` writes it for a `launch_thread` launch on `claude-code` and writes the resolved `permission_mode`; `StartedThread` carries the resolved model, effort and mode; the drain writes a token `resume_id` from `thread.started` through `upsert_thread` and clears `launch` when the event stream ends; `thread_set_permission_mode` writes a confirmed mode; `thread_stop` clears `launch` before it answers. Tests first, in `crates/tervin-app/tests/`: `a_composer_launch_of_claude_code_records_how_it_was_launched`, `a_board_launch_records_nothing_to_resume`, `the_session_id_the_agent_reports_reaches_the_row_and_its_column`, `a_session_id_that_is_not_a_short_token_is_not_recorded`, `a_confirmed_permission_mode_is_what_the_row_holds`, `a_stopped_thread_cannot_be_resumed_even_if_tervin_dies_at_once`, `a_session_that_ended_while_tervin_ran_cannot_be_resumed`.
60-    60	- [ ] T016 [US5] [BLOCKED: IPC review round 2 GO, brief as T014; the coordinating session runs it] `threads_resume_after_restart` (plan.md §7.2, §7.3): the checks in plan.md's order, each refusal sentence word for word and each clearing `launch`; held under `state.verdicts`, which `thread_forget` and `threads_forget_all` now take too; `register_launched_thread` given the stored row updates it and registers `Idle`; its first `invoke()` caller in the same commit (`ipc.registered.test.ts`): the window calls it once after `loadRecentThreads`, only while restore is on (`App.tsx:582`). Tests first, in `crates/tervin-app/tests/`, with real directories, a real Git worktree and a real profile: `a_resumed_thread_keeps_its_id_its_directory_and_its_record`, `a_thread_that_was_mid_turn_is_not_resumed`, `a_thread_with_no_session_id_is_refused_with_that_sentence`, `a_thread_whose_profile_changed_is_not_resumed_under_other_settings`, `a_thread_whose_profile_is_gone_is_not_resumed_under_another`, `a_thread_whose_directory_now_leads_elsewhere_is_not_resumed`, `a_thread_whose_worktree_git_no_longer_lists_is_not_resumed`, `a_second_call_starts_nothing_twice`, `a_stop_during_a_resume_lands_before_or_after_it_and_never_between`, `a_refusal_is_said_once`, `a_resumed_thread_is_sent_nothing_until_the_person_types` (the real `claude` where installed, returning early and saying so where not).
61-    61	- [ ] T022 [US5] [BLOCKED: IPC review round 2 GO, brief as T014; the coordinating session runs it] The Deck (plan.md §7.4): a resumed Thread's first timeline line from the outcome; a refused Thread's sentence under today's line. Dom tests in `ui/src/surfaces/agents/`, each sentence word for word: `a_resumed_thread_says_it_was_relaunched_and_that_nothing_was_sent`, `a_refused_thread_says_why_under_its_line`, `a_thread_that_was_mid_turn_reads_as_it_did_before`.
--
69-    69	
70-    70	- [ ] T018 [BLOCKED: the owner's answers; the owner unblocks it] Owner: Q1 (the Keychain item's access), Q2 (an agent seen in a pane), Q3 (open at login), Q4 (sealing the layout), Q5 (the interval). Each has a default the tasks above build on. After T011, the owner also sees the dialog a rebuilt Tervin raises at its first read of the key, which no test can show.
71-    71	- [x] T019 The four gates, one at a time, at `859137b8`, 2026-11-17: `cargo test --workspace --no-fail-fast`, 110 test binaries, 3,287 passed, 0 failed, 2 ignored (this spec changes no Rust); `pnpm exec vitest run --maxWorkers=4`, 384 files, 5,417 tests passed; `pnpm lint`, no warnings; `pnpm typecheck`, both projects clean. The e2e suite was not run.
72:    72	- [ ] T023 [BLOCKED: the coordinating session runs the reviews] Round 2 of the three reviews, with the briefs named in T011, T012 and T014; round 3 for any that says NO-GO, which is the last. A finding open after round 3 is deferred out of this spec with its finding, and its tasks become `DEFERRED`.
73-    73	- [ ] T024 [After T011 to T016 are built] The four gates, one at a time, at the head: `cargo test --workspace --no-fail-fast`, `pnpm exec vitest run --maxWorkers=4`, `pnpm lint`, `pnpm typecheck`, with the counts.
74-    74	
75-    75	---

hook: PostToolUse
hook: PostToolUse
exec
/bin/zsh -lc "git show spec-055-restore-after-restart:specs/055-restore-after-restart/spec.md | nl -ba | sed -n '65,103p;148,210p'" in /Users/quintinbotes/Projects/tervin-restore
exec
/bin/zsh -lc "git show spec-055-restore-after-restart:CLAUDE.md | nl -ba | sed -n '214,325p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-ITA3MztA' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-XY8x2iap' (errno=Operation not permitted)
    65	4. **Given** a pane with no saved output, **Then** it still says it is a new shell, with the time, and says nothing about output above it.
    66	5. **Given** a command that was running before the restart, **Then** it is not run again, and no Block is made from the restored output; Blocks recorded before the restart keep the status they had.
    67	
    68	### User Story 2 - Output written up to shortly before an unclean restart is kept (Priority: P1)
    69	
    70	**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx` or a sibling dom test with a real xterm; the real window cannot be power-cycled by a test, which tasks.md says.
    71	
    72	**Acceptance Scenarios**:
    73	
    74	1. **Given** a pane that printed output and no layout change since, **When** the checkpoint runs, **Then** that pane's output is saved.
    75	2. **Given** a pane that printed nothing since the last checkpoint, **Then** the checkpoint does not rewrite its row.
    76	3. **Given** a pane at a password prompt, **Then** the checkpoint saves nothing for it, as every other save already does not.
    77	4. **Given** restore switched off, **Then** the checkpoint writes nothing.
    78	
    79	### User Story 3 - The restore copy of a pane's output is sealed with a key in the Keychain, and never written in plaintext (Priority: P1) `[REVIEW: Keychain, schema]`
    80	
    81	**Independent Test**: `crates/tervin-app/tests/` against a real Keychain item in a throwaway file keychain made for the test (feasibility observed on this machine, plan.md "Testing"); the raw database file and its WAL read back as bytes.
    82	
    83	**Acceptance Scenarios**:
    84	
    85	1. **Given** a screen saved for restore through the save route, with no command run (so no Block holds it), **Then** it loads back, and neither the database file nor its WAL contains it in plaintext; the row holds a nonce and a ciphertext. This is a claim about the restore copy only: Blocks, the layout and each row's metadata are plaintext, as before.
    86	2. **Given** the key in the Keychain, **When** Tervin relaunches, **Then** the output is opened and drawn as US4 says.
    87	3. **Given** the key cannot be read, for any reason (the item is not found, the person pressed Deny, the keychain is locked and stays locked, its volume is unavailable), **Then** every row is kept, no key is made, no output is saved for the rest of this run, the layout is still saved with each pane naming the row it came from (FR-013), and each restored pane and Settings say why in macOS's words, once. Nothing is deleted and nothing is written in plaintext instead. The person discards rows that will never open by switching restore off and on and relaunching.
    88	4. **Given** no sealed row and no key, **Then** the first save makes one key; two saves at once make one key between them, and a second Tervin process minting at the same moment reads the first one's key rather than replacing it.
    89	5. **Given** restore switched off, **Then** every sealed row is deleted, including one from a save that was already on its way, by the next save at the latest. The key item is not deleted; Settings says it stays in the login keychain, opens nothing, and can be deleted in Keychain Access.
    90	6. **Given** a database an earlier build wrote plaintext output into, **When** this build opens it, **Then** those rows are deleted and no build, this one or an earlier one already running or started later, can write one again. The panes restore without that output and each says only that it is a new shell (US1 AS4); Settings' restore row says output saved before the seal was deleted, that its bytes can remain in the file's free space until reused, and that `VACUUM` on the file with Tervin closed removes them.
    91	
    92	### User Story 4 - Restored output reads as old (Priority: P2)
    93	
    94	**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx`, reading the classes xterm's DOM renderer puts on each cell.
    95	
    96	**Acceptance Scenarios**:
    97	
    98	1. **Given** saved output that set its own colours and reset them (`ESC[31m`, `ESC[0m`, `ESC[22m`), **Then** every cell of it is drawn faint, colours kept.
    99	2. **Given** the new shell's first output, **Then** it is not faint.
   100	3. **Given** a line saying when the output was saved, **Then** the time is the row's own `saved_at`, not the snapshot's, because a pane held at a password prompt keeps an older row (`commands.rs:8108-8111`). `[REVIEW: IPC]`, because `scrollback_load` returns no time today.
   101	
   102	### User Story 5 - A Claude Code Thread comes back, idle, under its own id (Priority: P2) `[REVIEW: IPC]`
   103	
   148	
   149	## Requirements
   150	
   151	### Functional Requirements
   152	
   153	- **FR-001**: `buildSnapshot` keeps every pane but a tmux control-mode pane. A pane in which an agent was observed is kept like any other and records `agentSession: { runtimeId, sessionId }` from its Thread, each validated against `^[A-Za-z0-9._-]{1,128}$` on save and on read, and dropped otherwise. The restored pane has no `threadId`, so its new shell's Blocks are the person's.
   154	- **FR-002**: A pane that got a new shell (no supervisor handed it back) writes, below any restored output and its existing line, one line naming the new shell or program and the local time it was started, and, for an observed agent, US6's line. The existing `replayedBanner` text is unchanged.
   155	- **FR-003**: Restored output is written faint: dim is in force at its start and re-asserted after every SGR inside it, and reset after it. Nothing in it reaches the PTY or a `BlockBuilder`.
   156	- **FR-004**: **N = 2,000 lines and the bound is 256 KiB of serialised output per pane, both kept from today.** 2,000 lines is about forty screens of a fifty-row pane: what you were doing, not the whole day, which Blocks keep. Colourised output reaches 256 KiB before 2,000 lines (2,000 eighty-column lines are 160 KB before a single SGR), so the byte bound is the one that binds, and it bounds the launch: twelve panes read and open at most 3 MiB. Sealing adds a 12-byte nonce and a 16-byte tag to a row. Raising either multiplies both the launch read and the checkpoint's writes (FR-005), and nobody has asked for more.
   157	- **FR-005**: While restore is on, every pane that wrote output since the last checkpoint is saved every **30 seconds**, through the existing `saveSession` and `scrollback_save`, and no other pane's row is rewritten. 30 s bounds what an unclean restart loses to half a minute of output. It bounds the writes to 256 KiB per pane with new output per 30 s: one pane streaming a log continuously is at most about 30 MB an hour; nothing is written for an idle pane. Serialising a 2,000-line pane on the window's thread costs time that has not been measured (T013).
   158	- **FR-006**: `[REVIEW: Keychain]` The restore copy of a pane's output is sealed in the host before it reaches the store, with AES-256-GCM (`ring`, already in `Cargo.lock` through `rustls`) under a 256-bit key generated with `getrandom`, a random 96-bit nonce per seal and the full tag, and as associated data a versioned, length-prefixed encoding of the pane's output key and its program, with a tag for a program present or absent. The key is one generic-password item with a fixed account in the login keychain, which the read and the add name explicitly, through `objc2-security` (already in `Cargo.lock`). It is minted only when no sealed row exists, by an add that never replaces an item; lookup and mint are serialised in the host. Any failure to read it keeps every row, mints nothing and saves no output for the rest of the run. Tervin never deletes the item. No code path writes the restore copy to disk unsealed, and none falls back to plaintext.
   159	- **FR-007**: `[REVIEW: schema]` The workspace database stays at schema 2. Its additive batch gains the sealed table, its `saved_at` index, and a trigger that aborts every insert into the old `pane_scrollback`; the same transaction deletes every row left in `pane_scrollback`, on every open. Nothing is claimed about bytes earlier builds left in free pages or the WAL.
   160	- **FR-008**: `[REVIEW: IPC]` `scrollback_load` answers with the row's `saved_at` and, when a row exists and could not be opened, why; the window's line uses both.
   161	- **FR-009**: `[REVIEW: IPC]` A new `threads_resume_after_restart()`, called once by the window after it reads the stored Threads and only while restore is on, relaunches each Thread that qualifies (FR-010) under its own id, in its recorded directory, with its recorded resume id, profile, model, effort and permission mode, and no prompt, after the same `resolve_launch` checks a launch passes. It refuses, with a sentence, a Thread with no resume id, a profile that is gone, runs another runtime or has changed, and a directory that is gone, resolves elsewhere, or whose worktree Git no longer lists on its branch. It holds the lock `thread_stop` takes, and `thread_forget` takes it too.
   162	- **FR-010**: `[REVIEW: IPC]` The host decides which Threads qualify, from the Thread rows: a launch through `launch_thread` on Claude Code records `launch` (profile id, profile digest, model, effort, canonical directory); the drain records the session id; a confirmed permission-mode change is recorded; a stop, the session ending while Tervin runs, or a refusal clears `launch`. A Thread qualifies when it has `launch`, a session id, and a last recorded state of idle or completed. The snapshot records no Threads.
   163	- **FR-011**: No change to the PTY, the daemon or its protocol, the OSC scanner, Block capture, the shell-integration hooks, the rules engine, the approvals path, the ledger, the `threads` table's columns, or any adapter in `agent-runtime`. The live handback is untouched.
   164	- **FR-012**: Nothing in this feature sends anything off the machine, and nothing is typed into or submitted to a pane.
   165	- **FR-013**: `[REVIEW: Keychain]` A pane's saved output is kept under its output key, which a restored pane inherits from the pane it replaces, so a launch that saves no output still writes a layout whose panes name the rows they came from. A committed layout carries no output key.
   166	
   167	### Key Entities
   168	
   169	- **SavedPane** (existing): gains `agentSession?: { runtimeId, sessionId }` (built) and `outputKey?: string` (FR-013, blocked).
   170	- **SessionSnapshot** (existing): unchanged apart from its panes. It records no Threads.
   171	- **SealedScrollback**: `pane_key` (the output key), `saved_at`, `program`, `cwd`, `nonce`, `sealed`.
   172	- **ScrollbackKey**: 32 bytes in one Keychain item, service `dev.tervin.app.scrollback`, account `restore-key`. Nothing about it is in the database.
   173	- **Thread** (existing): gains `launch?: LaunchRecord { profile_id, profile_digest, model, effort, cwd_canonical }`; its existing `resume_id` and `permission_mode` start being written (FR-010, blocked).
   174	
   175	## Success Criteria
   176	
   177	- **SC-001**: In the real window, a tab of panes one of which ran an agent comes back whole after a relaunch with no daemon, each pane in its directory, each saying it is a new shell with a time.
   178	- **SC-002**: After a marker is saved through the restore route with no command run, and loaded back, it is found in neither the database file nor its WAL (`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`).
   179	- **SC-003**: Every cell of restored output is faint and no cell of the new shell's output is.
   180	- **SC-004**: A resumed Thread's next prompt is the first user message sent to the agent after the relaunch; the only thing before it is the `initialize` handshake every launch sends.
   181	
   182	## Not claimed
   183	
   184	- **Running processes do not survive a reboot.** A command that was running is not run again; a pane says it is a new shell. Only a daemon keeps a process, and a daemon does not survive a reboot either.
   185	- **The layout is not sealed.** The snapshot in `workspaces` keeps each pane's directory, program, arguments and environment in plaintext, as today, and so do launch configurations in the same table (Q4).
   186	- **Blocks are not sealed.** Each command's output stays in the same database unencrypted (`blocks.output_inline`), as today. D1 seals the restore copy, not Tervin's history.
   187	- **A sealed row protects a copy of the database, and less than that against this login.** A copy of the file whose holder does not also have the Keychain cannot be read; a backup or a migration can carry the Keychain with it. A process running as the person, with the Keychain unlocked, can ask for the key; whether macOS asks first depends on Q1. A key read at the start of a run stays usable for that run if the Keychain locks later.
   188	- **Each sealed row's metadata is plaintext**: its output key, program, directory and saved time.
   189	- **Output an earlier build saved in plaintext is deleted as rows, not erased.** Its bytes, and copies in the WAL, can stay in the file's free space until SQLite reuses it; `VACUUM` on the file with Tervin closed removes them. A pane whose earlier output was deleted this way does not say so; Settings does.
   190	- **The key item outlives restore being switched off.** Tervin never deletes it; Keychain Access does.
   191	- **A key that cannot be read is not recovered from automatically.** The rows wait, and no output is saved, until the key can be read or the person switches restore off and on and relaunches.
   192	- **The output of the last 30 seconds before an unclean restart can be lost.**
   193	- **Whether Tervin opens after a restart is macOS's**, or a login item this spec does not add (Q3).
   194	- **A pane-held agent is not resumed in its pane** (Q2's default).
   195	- **Only Claude Code Threads started from the composer or a handoff are resumed.** Codex, ACP, local-model and Muse Threads, Threads a Task launched from the board, Threads in a container, and Threads a build before this one launched come back as rows (plan.md, I1 to I4). Codex's resume, which 027 US4.3 built and observed, is not wired to a restart in 055.
   196	- **A Thread that was mid-turn is not resumed**, so no turn is continued by an agent on its own.
   197	- **Whether a resumed Claude Code session found its conversation is not known until the next message.** Claude Code says nothing until it is prompted, and the adapter does not read the `initialize` answer as proof that the transcript loaded. The person's own `SessionStart` hooks run on the resume, as they do for `claude --resume` in a terminal.
   198	- **A resumed Thread's live timeline starts at the resume.** The timeline from before the restart is in the database and is not merged into the live view in 055; the first line says so.
   199	- **Every qualifying Thread is resumed however long it has been idle.** Stopping a Thread is what keeps it from coming back. Whether a ⌘Q quit leaves its Threads qualifying, as a crash does, has not been observed (tasks.md T026).
   200	- **Muse resume is unobserved**, and Muse is not launchable; nothing here changes either.
   201	- **The machine-restart wording is not built, and is out of 055.** The line says "after Tervin restarted", which is true whether or not the Mac did. Round 1 found that the proposed boot-time comparison can announce a reboot after a clock change in the same boot (plan.md, I8).
   202	
   203	## Decisions for the owner
   204	
   205	Each has a default the plan builds on.
   206	
   207	- **Q1 The Keychain item's access.** (a) The default ACL, trusting the build that made the item: macOS asks for the login password or Allow the first time each rebuilt Tervin reads the key, because an ad-hoc signature changes with every build, and Allow Once can ask again at a later launch; Deny means no output is restored or saved that run, and the saved output is kept for a later run. (b) Any application may read the item without asking: no prompts ever, and the seal then protects copies of the database and not this login. Default: (a), stated as the cost, because (b) is close to no Keychain at all against a process on this machine.
   208	- **Q2 An agent seen in a pane.** (a) The pane names the session and the command (US6), and nothing is typed. (b) The pane offers a button that types the command at the new prompt without Return, as a picker does. (c) The pane is started as `claude --resume <id>` instead of a shell, which is what cmux does when trusted; it is a program the person did not choose at that moment, and when it exits the pane has no shell. (d) The command is typed and submitted, which `CLAUDE.md` forbids outside `steprunner.ts` and would need its argument. Default: (a). D2 says Threads resume automatically; that is built for the Threads Tervin launched (US5), and this question is what it means for a session Tervin only watched.
   209	- **Q3 Open at login.** Whether Settings offers a login item. Default: not in this spec.
   210	- **Q4 Sealing the layout too.** The snapshot carries profile environments, which may hold values a person typed. Default: not in this spec; SECURITY.md's Known gaps already lists profile environments.

 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-bXJ6mO0T' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-GEJ5dMzG' (errno=Operation not permitted)
   214	pane tree live, so a component that is not a surface belongs there whatever phase it was
   215	written in. `ui/src/terminal` is the fourth row and is neither
   216	of those: it is what is drawn *inside* the terminal, on elements xterm.js owns, so nothing in it
   217	is a surface and nothing in it is chrome. `ui/src/components/ui` and `ui/src/design/tervin`
   218	are the vocabulary every surface is built out of. `ui/src/design/redrawn.ts` lists the folders
   219	and files Tailwind reads, and `tailwind.css`'s `@source` lines are held equal to it, because a
   220	utility emitted from a file that still writes an old class name would restyle that element.
   221	`docs.cratemap.test.ts` holds the crate rows against
   222	`docs/ARCHITECTURE.md` and reads none of the `ui` ones, which its own header says is
   223	deliberate: they are not crates, and the two documents describe the UI at different
   224	resolutions.
   225	
   226	`.tervin/` is the project's own committed directory of workflows, notebooks, saved
   227	commands, launch configurations and specs. `block-engine` parses it and can do nothing
   228	else with it: `no_route_here_writes_or_runs_anything` fails the build if a write or a
   229	process route appears in `workspace_dir.rs`, `workflow.rs`, `notebook.rs` or
   230	`spec_file.rs`, the last of which reads `.tervin/specs/<slug>.md` on its own, outside
   231	`workspace_dir::Member`, because a Spec is board vocabulary and not a workflow. It
   232	arrives with `git clone` from whoever wrote it, so read the `.tervin/` section of
   233	ARCHITECTURE.md before changing anything on that path.
   234	
   235	## The honesty rule
   236	
   237	> **Tervin never claims a capability it does not have.**
   238	
   239	This is not a style preference; it is the product. Code that makes Tervin look more
   240	capable than it is gets declined even when the code is good.
   241	
   242	- **Do not upgrade a capability on the strength of configuration.** A capability
   243	  becomes `Supported` when something has been *observed working*, not when it has been
   244	  set up. If you cannot observe it, it stays `Partial` with a note saying why.
   245	- **`Unsupported` requires a reason, `Partial` requires a note.** The type gives each
   246	  a field for one and does not check it — `CapabilityLevel::unsupported("")` compiles.
   247	  What enforces it is `every_capability_a_runtime_declares_absent_says_why` in
   248	  `crates/tervin-app/tests/capability_surface.rs`, which walks every field of every
   249	  adapter the app registers and fails on a blank one. Do not write "not supported":
   250	  write what the user should do instead.
   251	- **Never present an observation as a gate.** If Tervin can see an action but not stop
   252	  it, `enforceable` is false and the UI says "observed", not "approved".
   253	- **Do not drop what you cannot classify.** Emit `runtime.unclassified` and keep the
   254	  raw payload. Dropping it makes the timeline quietly incomplete; guessing makes it
   255	  quietly wrong.
   256	- **Never answer `allow` through a Claude Code hook** — only `deny` or `defer`. `allow`
   257	  skips the runtime's own checks.
   258	- **Never add a code path that sends anything the user did not attach.** No scrollback,
   259	  no file contents, no environment. This holds for local endpoints too: they feel safe,
   260	  which is what makes the temptation real.
   261	
   262	## The testing standard
   263	
   264	> **Test against the real thing, or say plainly that you did not.**
   265	
   266	Mocks are allowed for things that are genuinely external and slow, but never for the
   267	thing under test. Writing a terminal feature? Drive a PTY. Writing a protocol adapter?
   268	Speak the protocol over a real pipe or socket. In practice that means real `vim`,
   269	`less`, `zsh`, `/bin/sh`; real temporary Git repositories; a real ACP agent over a real
   270	pipe; a hand-written HTTP server with real chunked SSE.
   271	
   272	- **Name a test as a claim about behaviour.** `a_denied_permission_is_actually_denied`,
   273	  not `test_permissions`. The name should tell a reader what breaks if it fails.
   274	- **Assert the thing that matters, not the thing that is easy.** "The gate ran" is
   275	  weak. "The command did not execute and the agent was told why" is the claim.
   276	- **Tests that need an absent binary return early rather than failing.** A contributor
   277	  without `vim` installed should not see a red suite.
   278	- **If something could not be verified, write that down.** Unverified is always
   279	  acceptable; discovering it later is not.
   280	
   281	## Load-bearing invariants
   282	
   283	Breaking one of these looks harmless and is not.
   284	
   285	- **State that changes per frame does not live in React.** Scrollback lives inside each
   286	  xterm instance. A store would re-render on every frame of output.
   287	- **Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as
   288	  an `ArrayBuffer`.
   289	- **Panes are a tree, not a list.** Splitting one half of an existing split is the
   290	  second thing anyone does in a terminal, and a list cannot express it.
   291	- **The Terminal surface is outside the `Suspense` boundary, not inside it.** Every other
   292	  surface is `React.lazy` and fetched when somebody opens it, under one boundary whose
   293	  fallback draws `null`; the Terminal is static and is a *sibling* of that boundary. React
   294	  does not delete a suspended boundary's existing children, it writes `display: none` on
   295	  them and draws the fallback beside them, leaving their effects alone, so a `TerminalPane`
   296	  in there would keep its PTY and lose its screen for the length of the first fetch of
   297	  whatever else was opened. Static as well as outside, because a surface that is never
   298	  unmounted has its chunk fetched at every launch anyway and an unconditional child
   299	  suspends the whole switch. Two files hold this and they hold different halves.
   300	  `a_suspended_boundary_hides_its_siblings_and_keeps_their_effects` in
   301	  `app.codesplit.dom.test.tsx` is the reading of React that the sentence above rests on,
   302	  taken on 19.2.8 under jsdom; it fails when React changes rather than when Tervin does,
   303	  which is precisely the event that would put this argument back in question.
   304	  `app.codesplit.test.ts` holds the arrangement in `App.tsx` and the reason written beside
   305	  each exception; the other is `BoardSurface`, which was the surface every launch opened on
   306	  and has stayed in the first chunk since `store.ts` moved the launch to the Terminal,
   307	  because nobody has measured the launch with it split out. It is *inside* the
   308	  boundary and conditional, which is the half the Terminal's exception is not about: what
   309	  the Terminal buys by sitting outside is a pane that is never unmounted. `UnbuiltSurface`
   310	  was a third, static so that saying a place did not exist cost no fetch, and it went when
   311	  spec 011 built the last surface it drew. Review, History, Graph, Usage, Diagnostics,
   312	  Settings and Agents are the seven lazy ones. The three surfaces spec 048
   313	  folded into another are lazy one level down: `BoardSurface` fetches `SpecsSurface` when
   314	  its Specs view is opened, and `HistorySurface` fetches `RunsSurface` and `LedgerSurface`
   315	  when theirs are, so a view nobody opens costs the launch nothing and Board's own place
   316	  in the entry chunk is unchanged.
   317	- **There are nine surfaces and exactly one list of them.** `SURFACES` is exported from
   318	  `App.tsx`, and the sidebar, the More menu, the command palette, the keymap's dispatch
   319	  and every test that enumerates surfaces read it rather than declaring their own. This is
   320	  a defect that already happened: the palette built its Surface rows from a literal of its
   321	  own, the copy fell a member behind, and History was the one surface a search could not
   322	  find, while being bound to a chord, drawn in the nav and named in the keymap's action
   323	  table. Two lists cannot disagree if there is one.
   324	
   325	  **Four carry `primary: true`, which is where in the sidebar a surface is drawn rather

exec
/bin/zsh -lc "git show spec-055-restore-after-restart:specs/055-restore-after-restart/plan.md | nl -ba | sed -n '1,213p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-Na4zDQlV' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-fRUdAGPP' (errno=Operation not permitted)
     1	# Implementation Plan: Restore after a restart
     2	
     3	**Branch**: `spec-055-restore-after-restart` (cut from `origin/v3-p4-models` at `d46bfe69`) | **Date**: 2026-11-17, revised 2026-11-19 after round 1 of the three reviews | **Spec**: [spec.md](spec.md)
     4	
     5	## Where this sits
     6	
     7	An owner-requested addition beside the waves of `docs/superpowers/plans/2026-11-14-road-to-standard.md`, as 051 and 053 were. It is not in a wave. It touches gap 19 of that plan's table ("An agent's conversation resumed after a restart", spec 027 US4, 045): 027 US4.3 built the adapter half (`thread/resume` where a Thread ran, `thread/fork` anywhere else), and this spec builds the route that calls it after a relaunch, for Claude Code only (see I2, I3 below). It does not need 045.
     8	
     9	## Summary
    10	
    11	Most of a restore exists: the snapshot, the per-pane output, the per-pane live handback, the Threads read back from the database. Four things are added.
    12	
    13	1. **Nothing restorable is dropped** (G2). `buildSnapshot` stops leaving out a pane an agent was seen in, and records which session it saw. Window only. Built.
    14	2. **The window saves output while it flows** (G1), every 30 seconds for the panes that wrote any, through the existing save. Window only. Built.
    15	3. **A restored pane says what it is** (G4): its old output faint, the existing line unchanged, then a line naming the new shell and its start time, and, where an agent was seen, the session and the command that continues it. Window only. Built.
    16	4. **The seal and the resume** (G3, G5), narrowed on 2026-11-19 after round 1 of the three reviews. The restore copy of each pane's output is sealed in the host with a key in the login keychain, and the old plaintext table is emptied and closed to every build. A Claude Code Thread started from the composer, and idle when Tervin last ran, is relaunched under its own id. These are the protected surfaces below. Not built.
    17	
    18	## Round 1 findings and answers (2026-11-19)
    19	
    20	Round 1 ran on 2026-11-19 with the three briefs `docs/superpowers/plans/2026-11-17-055-review-brief-{sqlite-schema,ipc,keychain}.txt`, and its records are `reviews/sqlite-schema-round1.md`, `reviews/ipc-round1.md` and `reviews/keychain-round1.md`. All three said NO-GO. The findings are numbered here in each record's order. Each answer is one of three kinds: **changed** (the design now does something else, and the row says where), **narrowed** (055 no longer does or claims it, and the row says what the person sees instead), or **declined** (with a reason). None is declined. The owner's rule for converging is applied throughout: where a finding could be met either by narrowing what 055 does or by adding mechanism, it is narrowed; where only mechanism meets it, the mechanism is the reviewer's own smallest form or smaller, and the row says so.
    21	
    22	### The SQLite schema
    23	
    24	| # | Finding (round 1) | Kind | Answer | Where |
    25	|---|---|---|---|---|
    26	| S1 | P1. Plaintext a prune freed before the upgrade stays on the freelist; the step's `DELETE` finds no row and cannot reach it | narrowed | 055 no longer claims that the bytes of output saved before the seal are gone from the file. It deletes the rows and makes the old table refuse every insert; it runs no `VACUUM` and sets no `secure_delete`. What the person sees: Settings' restore row and SECURITY.md say that output saved before the seal was deleted as rows, that its bytes can stay in the database file's free space until SQLite reuses it, and that running `VACUUM` on the file while Tervin is closed removes them. | §5; spec US3 AS6, Not claimed |
    27	| S2 | P1. The version stamp commits before `wal_checkpoint(TRUNCATE)` succeeds, and the next open sees version 3 and skips the step | narrowed | There is no version stamp and no step: `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The delete runs on every open inside `migrate`'s transaction, where it does nothing once the table is empty, so no open can skip it. 055 makes no claim about the WAL, so nothing waits on or verifies a checkpoint and no cleanup-pending flag is kept. | §5 |
    28	| S3 | P1. An already-open schema-2 app writes plaintext with its old `INSERT OR REPLACE` after the upgrade | changed; new mechanism, the reviewer's own | A `BEFORE INSERT` trigger on `pane_scrollback` that raises `ABORT`, in the additive batch, in the same transaction as the delete. It stops every build from before the seal, one already running and one started later, which is what lets the version stay at 2: a schema-2 build still opens the file and keeps its Blocks, Threads and history, and only its save of a pane's output fails, an error that build already discards (`ui/src/lib/store.ts:5472-5479`, `.catch(() => {})`). | §5 |
    29	| S4 | P2. A pane whose plaintext row the upgrade deleted cannot say why its output is missing | narrowed | No per-pane notice, and the migration records nothing. On the first launch after the upgrade a pane comes back with no earlier output and says only that it is a new shell, with the time (US1 AS4); Settings' restore row says that output saved before the seal was deleted. | §5; spec US3 AS6 |
    30	
    31	### The IPC surface
    32	
    33	| # | Finding (round 1) | Kind | Answer | Where |
    34	|---|---|---|---|---|
    35	| I1 | P1. A container Task's Thread could be resumed on the host while its container may still write to the checkout | narrowed | Only a Thread launched through `launch_thread` (the composer and the handoff, `crates/tervin-app/src/commands.rs:5092-5127`) qualifies. That path never sets a container: `thread_launch_config` (`:5214-5250`) leaves `LaunchConfig.container` unset, a container is set only by the Board's launch (`crates/tervin-app/src/work.rs:4703`), and the Board registers its Threads through `work.rs:5181`, which writes no launch record. A Task's Thread comes back as today, "did not survive the restart · was {doing}" or done; Settings' restore row says which Threads are resumed. | §7.1, §7.4; spec US5 AS3 |
    36	| I2 | P1. An ACP agent handling `session/load` can read files before the person types | narrowed | Only Claude Code Threads qualify; no ACP Thread is resumed automatically in 055. Its row reads as today. | §7.1; spec US5 AS3 |
    37	| I3 | P2. The launch path leaves no resume id, no resolved model and the literal `default` mode on the row, so a resume has nothing true to read | changed; new mechanism, needed for any resume | The drain writes the `resume_id` a `thread.started` event reports into the row, JSON and indexed column. Registration writes the launch's resolved permission mode into the row's existing `permission_mode`, and `thread_set_permission_mode` (`commands.rs:5484-5494`) writes a mode the adapter confirmed. A qualifying launch records `launch`: the profile id, a digest of the profile, the model, the effort and the canonical directory. A row with no resume id is refused with "Tervin has no saved session id for this Thread." The Codex transport and Codex's reading of `default` leave with Codex (I2's narrowing to Claude Code). | §7.1 |
    38	| I4 | P2. A Thread with no recorded profile would resume under the current default, another account's binary and environment | changed and narrowed | No fallback to any default. The resume looks the recorded profile id up exactly (`crates/tervin-app/src/state.rs:1475-1481` answers nothing for an unknown id) and refuses a profile that is gone, now runs another runtime, or whose digest differs from the one recorded at launch, which is any edit to its binary, arguments, environment, endpoint, model or mode. It then passes `resolve_launch` (`commands.rs:5024-5089`) exactly as a launch does: missing secrets, a built-in's binary, the model and effort choices. A row from before 055 has no record and is not resumed. The gated-transport half is Codex's and leaves with Codex. | §7.2 |
    39	| I5 | P2. A directory that still exists inside a listed worktree can resolve through a symlink to another checkout | changed and narrowed | The launch records the canonical directory, and the resume refuses unless the directory's canonical path today equals it and, for a worktree Thread, unless `git worktree list --porcelain` lists the canonical worktree on the recorded branch. Codex's `thread/read`-or-`thread/fork` half leaves with Codex. | §7.2 |
    40	| I6 | P2. Stop, resume and a verdict can disagree about who owns a session; a stopped Thread in an old snapshot comes back | changed and narrowed | Eligibility is the host's `launch` record and not a snapshot list (FR-010's list is gone): `thread_stop` clears it before it answers, the drain clears it when the session ends while Tervin runs, and a refusal clears it. The resume holds `state.verdicts` (`state.rs:970`, the lock `thread_stop` already takes at `commands.rs:6252`) from its first read to its last registration, `thread_forget` and `threads_forget_all` take it too, and a Thread already live is skipped, so a second call starts nothing twice. A Task's Thread is never resumed (I1), so no verdict, archive or Send back meets a resume. | §7.3 |
    41	| I7 | P2. The Deck's state cannot establish eligibility, idle readiness or the history to show | changed and narrowed | The host reads candidates from every `threads` row with a launch record, independent of the 60-row page and of whether any pane restores. Only a Thread whose last recorded state is `idle` or `completed` qualifies, so there is no interrupted-turn fact to carry: a Thread that was mid-turn is not resumed and reads as today. The host registers a resumed Thread as `Idle` itself, because Claude Code says nothing until it is prompted, and its first timeline line says what is and is not known. The timeline from before the restart is not merged into the live view in 055, and that line says so. | §7.3, §7.4 |
    42	| I8 | P2. `kern.boottime` later than the snapshot can announce a reboot that did not happen | narrowed | The Mac-restart wording and `booted_at` are out of 055. The pane's line keeps "after Tervin restarted", which is true whether or not the Mac restarted. T017 is DEFERRED with this finding. | spec Not claimed |
    43	
    44	### The Keychain seal
    45	
    46	| # | Finding (round 1) | Kind | Answer | Where |
    47	|---|---|---|---|---|
    48	| K1 | P1. `errSecItemNotFound` can come from a keychain that is only unavailable, and point 5 then deletes rows that could still be opened | narrowed | No automatic deletion and no replacement key on any status. Every failure to read the key (not found, Deny, locked, anything else) means the same thing for the rest of the run: the rows are kept, no key is minted, no output is saved, and the pane and Settings say so in macOS's words. The read and the add name the login keychain explicitly. A key is minted only when no sealed row exists. Discarding rows that will never open again is the person's act: Restore off, on, and a relaunch. | §4.2 |
    49	| K2 | P2. A launch where the key is refused rewrites the layout with new pane ids, so the next launch looks for rows that do not exist and the kept rows are retained away | changed; window, small | Rows are keyed by a pane's output key, which a restored pane inherits (`SavedPane.outputKey`), and no longer by the pane id each restart replaces. A run that saves no output still writes a layout whose panes name the rows they came from, and retain keeps those rows. With no purge on any key failure (K1), a later lookup never reads as ordinary absence. | §6 |
    50	| K3 | P2. Two first saves can mint two keys; a crash between the add and recording the id leaves an untracked item | changed; less mechanism than round 1 | One fixed account and no key id in `kv`. Lookup and mint run under one host mutex shared by loads and saves; the mint is an add that never replaces, and `errSecDuplicateItem` means another process minted first, whose key is then read. With one account there is no pending id to record, and no item a crash can leave untracked. | §4.2 |
    51	| K4 | P2. Switching restore off can leave a row sealed under a deleted key; an empty retain list during normal saving retires the key | narrowed | Tervin never deletes the key item. Switching restore off deletes every row, and each save while it is off deletes again, which removes a row from a save that had already left the window. No key is retired, so no row can name a retired key. Settings says the item stays in the login keychain as "Tervin restored terminal output", opens nothing once the rows are gone, and can be deleted in Keychain Access. | §4.4 |
    52	| K5 | P2. NUL-separated associated data lets two different (pane, program) pairs encode the same | changed | A versioned, length-prefixed encoding with an explicit tag for a program present or absent. | §4.3 |
    53	| K6 | P2. The plaintext test and the documents claim more than the seal covers: a marker printed by a command also reaches `blocks.output_inline` | narrowed | The claim, the test and the documents are scoped to the restore copy. The test hands a marker to the save directly, so no command ran and no Block holds it, proves the round trip, then reads the database file and its WAL. | §4.5; spec US3 AS1, SC-002 |
    54	
    55	### What 055 no longer does after this revision
    56	
    57	- Resume a Codex, ACP, local-model or Muse Thread, a Task's Thread from the board, or a Thread in a container. Each comes back as a row, as today.
    58	- Resume a Thread that was mid-turn. It reads as today: "did not survive the restart · was {doing}".
    59	- Resume a Thread that a build before 055 launched (no launch record), or under any profile but the one it started with, unchanged.
    60	- Show a resumed Thread's timeline from before the restart in its live view.
    61	- Say "after this Mac restarted".
    62	- Recover by itself from a key it cannot read: no deletion, no new key, until the person switches restore off and on.
    63	- Delete the Keychain item when restore is switched off.
    64	- Erase the bytes of output an earlier build saved in plaintext, or tell a pane after the upgrade that its earlier output was deleted.
    65	- Record the live Threads in the snapshot (FR-010's `SessionSnapshot.threads` is gone).
    66	
    67	### Mechanism that remains, each the smallest that meets its finding
    68	
    69	The insert trigger (S3); the resume id the drain writes, the permission mode registration and the mode command write, and the launch record (I3); the profile digest (I4); the canonical-directory and worktree checks (I5); the launch record cleared by stop, by the session's end and by a refusal, and the existing lock taken by forget (I6); the host registering a resumed Thread as idle (I7); the output key (K2); the host mutex and the add-only mint (K3); the encoding (K5).
    70	
    71	## Technical Context
    72	
    73	**Language/Version**: Rust 1.82 MSRV (host), TypeScript with React 19 (window).
    74	
    75	**Primary Dependencies**: none new for what is built. The seal makes three crates already in `Cargo.lock` direct dependencies of `tervin-app`: `objc2-security` 0.3.2 (`Cargo.lock:2954`, already there through the `objc2` crates, with the `SecBase`, `SecItem` and `SecKeychain` features; its `rust-version` is 1.71), `ring` 0.17.14 (through `rustls`) and `zeroize` 1.9.0. `security-framework` is not added: round 1 found that its plain setter can update a duplicate item, that its item `delete()` discards the status, and that its 3.7.0 manifest requires Rust 1.85. `getrandom` 0.3.4 and `sha2` 0.11.0 are already direct dependencies. `cargo deny check` runs in the commit that adds them.
    76	
    77	**Storage**: the snapshot keeps its place in `workspaces` (`last-session`) and gains two optional fields per pane, `agentSession` (built) and `outputKey` (§6), under the reading `name`, `titlePinned` and `backendId` were added under (`ui/src/lib/session.ts:150-163`): a file without one has no session to name and keeps its output under the pane's id, which is what its absence says, so `SESSION_VERSION` does not move. The workspace database stays at schema 2 and gains one table, one index and one trigger in the additive batch (§5). A `Thread` row gains one JSON field, `launch`, with a serde default; the `threads` table's columns do not change.
    78	
    79	**Testing**: `pnpm exec vitest run --maxWorkers=4` for `session.ts` (pure) and a real xterm in `terminal-restore-copy.dom.test.tsx`, with the Tauri boundary stubbed as that file already stubs it and says so. The seal's tests run against a real Keychain item in a throwaway file keychain: on this machine, on 2026-11-17, `security create-keychain -p … <scratch>/probe.keychain-db`, `add-generic-password`, `find-generic-password -w`, `delete-generic-password` and `delete-keychain` all succeeded without a dialog and left the user's search list unchanged. A test creates its keychain that way and opens it through `objc2-security`'s `SecKeychain::open` and `unlock`; production code takes the keychain as a parameter and is given the login keychain (`SecKeychain::copy_domain_default`). The schema's tests open real files with two connections. The resume's tests drive the real `claude` where installed (returning early and saying so where not), with a real profile and real directories. What no test here can show is the dialog an ad-hoc-signed rebuild gets (Q1): a person has to see that (T018).
    80	
    81	**Target Platform**: macOS.
    82	
    83	**Constraints**:
    84	
    85	- *Restored bytes never reach a `BlockBuilder`* (CLAUDE.md, "A pane may say its session is live…"). Everything restored is `term.write`, as today.
    86	- *A pane says it is live only when a supervisor handed it back.* The new lines are written only on the path where `attachPty` answered `false` (`TerminalPane.tsx:4237-4242`).
    87	- *Nothing is sent that the user did not attach; nothing is typed into a pane.* The agent line names a command and types nothing (Q2's default). A resumed Thread is started with no prompt.
    88	- *State that changes per frame does not live in React.* The checkpoint's "this pane wrote output" mark is a module-level `Set` beside `handlesByPane` in `TerminalPane.tsx`, written from the output callback and taken by a timer; the store never sees it.
    89	- *No plaintext restore copy is written more often before the seal exists.* The 30-second checkpoint (`859137b8`) merges with or after the seal ("Merge order", below).
    90	
    91	## Design
    92	
    93	### 1. Keep every restorable pane (FR-001, US1, US6)
    94	
    95	`session.ts`: the filter at `:249` becomes `pane && !pane.tmuxCc`. Its comment's claim, "a pane hosting an agent Tervin launched", was not what `Pane.threadId` marks (spec.md, G2), and the restored pane is a fresh shell either way: `SavedPane` has no `threadId`, `restoreSession` builds panes with `makePane` (`threadId: null`), so the new shell is never bound to the old Thread and its Blocks are the person's.
    96	
    97	`SnapshotSource` gains `threads?: Record<string, { runtimeId: string; resumeId?: string | null }>`, which the store's `threads` satisfies. A kept pane whose `threadId` names a Thread with a runtime id and a resume id that are both short tokens (`^[A-Za-z0-9._-]{1,128}$`) records `agentSession: { runtimeId, sessionId }`; anything else records nothing. `parseSnapshot` applies the same test to what it reads, because the file is read from disk and the two strings are later written into a terminal.
    98	
    99	`ThreadView` gains `resumeId?: string | null`, written by `observeThread` from `ObservedThread.resume_id` (kept from the previous observation when one arrives without it). `Pane` gains `restoredAgent?`, set by `restoreSession` from the planned pane, read once by `TerminalPane`, and not saved: it describes the pane before the restart, as `restoreKey` does.
   100	
   101	### 2. The checkpoint (FR-005, US2)
   102	
   103	`TerminalPane.tsx` keeps `outputSinceCheckpoint: Set<string>` beside `handlesByPane`. The two output callbacks that feed a snapshot pane (the spawn's at `:4103-4106` and the attach's at `:3950-3953`) add the store's pane id to it; a tmux control-mode pane is never in a snapshot and is not marked. `checkpointSerialiser()` takes the set and empties it, returning `null` when it was empty and otherwise a serialiser that answers `serialisePane(id)` for a marked pane and `null` for every other. `saveSession` already skips a pane whose serialiser answers `null` (`store.ts:5454-5455`), so an idle pane's row is not rewritten; the snapshot, which is small, is written as on every save, and `scrollbackRetain` keeps every row the snapshot names. `App.tsx` runs it every `CHECKPOINT_MS = 30_000` beside the debounced save, while restore is on.
   104	
   105	A layout save or a flush does not empty the set; the next checkpoint then saves a pane twice, which costs one row write and keeps the two writers independent.
   106	
   107	### 3. What a restored pane says (FR-002, FR-003, US1, US4, US6)
   108	
   109	In `restoreScrollback` (`TerminalPane.tsx:3892-3910`), which runs only after an attach answered `false`:
   110	
   111	- the saved output goes through `faintRestored(saved)`: `ESC[2m` before it, `;2` appended to every SGR inside it (`ESC[` then only digits, `;` and `:` then `m`, so `ESC[>4;2m` is untouched), `ESC[m` written as `ESC[0;2m`, and `ESC[0m` after it. Parameters apply left to right, so dim is the last word of every SGR and colours survive;
   112	- `replayedBanner()` is written under it, unchanged;
   113	- then, whether or not anything was saved, `restoredAgentBanner(agent)` when the pane carries one, and `newShellBanner(startedAt, program)`: "a new shell, started HH:MM after Tervin restarted", or for a pane restored with a program, "started again at HH:MM after Tervin restarted, as a new process". The time is `formatClock` (`ui/src/lib/time.ts:65`), the clock History already uses. "After Tervin restarted" is true whether or not the Mac did; the boot-time wording is out of 055 (I8).
   114	
   115	The agent line for `claude-code` names `claude --resume <id>`, the flag the adapter passes (`claude/mod.rs:464-466`) for the id that names the transcript `pane_agents.rs` reads (`:55-58`, `:293`). For any other agent the line names the agent and the id and no command, because no other agent's command has been observed with an id read from a pane.
   116	
   117	### 4. The seal (FR-006; blocked on the Keychain review, round 2)
   118	
   119	#### 4.1 Where it runs
   120	
   121	A new `crates/tervin-app/src/scrollback_seal.rs` owns the key and the cipher, and nothing else in the tree reads the key. `save_scrollback` (`commands.rs:8112-8136`) runs, in order: the password-prompt refusal (unchanged); the trim to the last 256 KiB at a UTF-8 boundary, moved from `Store::save_scrollback` (`crates/block-engine/src/store.rs:2265-2296`) because the store no longer sees text; the seal; `Store::save_sealed_scrollback`. `block-engine` has no crypto and is never handed the text.
   122	
   123	#### 4.2 The key
   124	
   125	One generic-password item: service `dev.tervin.app.scrollback` (the bundle identifier is `dev.tervin.app`, `crates/tervin-app/tauri.conf.json:5`), account `restore-key`, label "Tervin restored terminal output". It lives in the login keychain, which the add names with `kSecUseKeychain` and the read names with `kSecMatchSearchList`, so neither depends on the default keychain or the search list. Default access, which trusts the application that created the item (Q1 (a)). `kSecAttrSynchronizable` is not set and `kSecUseDataProtectionKeychain` is not used, so the item is a file-based login-keychain item that iCloud Keychain does not sync.
   126	
   127	For each run the host holds one `Mutex<SealState>`, shared by every load and save, so lookup, mint and first use are one critical section:
   128	
   129	- *Unknown*, at launch. The first load or save reads the item with `SecItemCopyMatching`. Found: *Ready*, holding the key.
   130	- *Not found, and `Store::any_sealed_scrollback()` answers false*: mint. 32 bytes from `getrandom`, then `SecItemAdd`, which never replaces an existing item. Success: *Ready*. `errSecDuplicateItem`: another process minted first; read again, once, and take its key. Any other status: *Unavailable*.
   131	- *Not found, and a sealed row exists*: *Unavailable*. The rows may belong to a keychain that is only unreachable now (K1), so nothing is deleted and no key is minted.
   132	- *Any other status* (Deny, Cancel, a locked keychain whose unlock dialog was dismissed, an unavailable volume): *Unavailable*, with macOS's message for the status from `SecCopyErrorMessageString`.
   133	
   134	*Unavailable* is final for the run: no second dialog, no mint, no deletion. Every save answers the refusal sentence; every load of an existing row answers `unreadable` with it (§8), and the pane draws it once: "Output saved before this launch was not opened: macOS did not give Tervin the key that sealed it ({macOS's message}). It is kept, and no output is being saved this run. If the key is gone for good, switch Restore off and on in Settings and relaunch to discard it." Settings' restore row says the same while it holds. Off, on and a relaunch is the explicit reset: off deletes every row (§4.4), so the next run finds no row and mints.
   135	
   136	In memory: the 32 bytes are read into a buffer Tervin owns, `ring::aead::LessSafeKey` is built from it, and the buffer is cleared with `zeroize`. That is all that is claimed: copies inside the Security framework and its FFI, `ring`'s expanded key, and the text itself in IPC and in the renderer are not wiped, and a key loaded at the start of a run stays usable for that run if the keychain locks later.
   137	
   138	#### 4.3 The cipher
   139	
   140	AES-256-GCM through `ring::aead::AES_256_GCM`, a fresh 96-bit nonce from `getrandom` for every seal, the full 16-byte tag, and the text handed back only after `open_in_place` authenticates it. The associated data is
   141	
   142	```
   143	b"tervin-restore-seal\x01"
   144	‖ u32 big-endian length of the output key ‖ the output key (UTF-8)
   145	‖ 0x00                                        when the row has no program
   146	  or 0x01 ‖ u32 big-endian length ‖ program   when it has one
   147	```
   148	
   149	so `(pane "p", program "x\0y")` and `(pane "p\0x", program "y")` differ, and `None` differs from `Some("")`. The row's program is compared before opening, as today, so a row saved for another program is absent rather than unreadable; a row whose tag fails is `unreadable` for that pane alone. Volume: round 1 counted about 12.6 million checkpoint seals a year for twelve continuously busy panes, against the 2^32 random-nonce limit per key, which is over three centuries at that rate.
   150	
   151	#### 4.4 Switching restore off
   152	
   153	The window's off branch (`store.ts:5436-5443`) calls `scrollbackRetain([])`, which deletes every sealed row; that branch runs on every save while restore is off, so a sealed row from a save that had already left the window when the switch moved is deleted by the next save, at the latest the first save of the next launch. The Keychain item is not deleted, so no key is ever retired and no row can name one. Settings, with restore off, says: "Saved output is deleted. Its key stays in your login keychain as 'Tervin restored terminal output' and opens nothing now; you can delete it in Keychain Access."
   154	
   155	#### 4.5 What is claimed, and the test that holds it
   156	
   157	Claimed: no code path writes the restore copy of a pane's output to disk unsealed, and none falls back to plaintext when the key is unavailable. Not claimed: Blocks (`blocks.output_inline`, `store.rs:763`), the layout in `workspaces`, and each sealed row's metadata (output key, program, directory, saved time) are plaintext, as before.
   158	
   159	`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`: a marker handed to `save_scrollback` directly, so no command ran and no Block holds it; loaded back through the same route `scrollback_load` takes, to prove it was saved; then the database file and its `-wal` read as bytes while the store's connection is still open, so a close-time checkpoint cannot hide a copy. Beside it: `a_row_moved_to_another_pane_does_not_open`, `a_key_that_cannot_be_read_keeps_the_rows_and_saves_nothing_this_run` (not found with rows, and a refused read), `two_first_saves_mint_one_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`.
   160	
   161	#### 4.6 The documents, in the same commit
   162	
   163	`SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true: one item in the login keychain; it protects the restore copy in a copy of the database whose holder does not also have the key (a backup or a migration can carry the keychain too); under Q1 (a) another process reading it gets a dialog, under (b) it would not; a changed build can ask at its first read, and Allow Once can ask again at a later launch; iCloud Keychain does not sync it; a key read at the start of a run stays usable for that run; Blocks, the layout and row metadata are readable; and output saved before the seal was deleted as rows, its bytes possibly still in the file's free space (§5).
   164	
   165	### 5. The schema (FR-007; blocked on the schema review, round 2)
   166	
   167	`SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. In the batch in `Store::migrate` (`store.rs:295-`), beside `pane_scrollback` (`:480-489`):
   168	
   169	```sql
   170	CREATE TABLE IF NOT EXISTS pane_scrollback_sealed (
   171	    pane_key  TEXT PRIMARY KEY,
   172	    saved_at  TEXT NOT NULL,
   173	    program   TEXT,
   174	    cwd       TEXT,
   175	    nonce     BLOB NOT NULL,
   176	    sealed    BLOB NOT NULL
   177	);
   178	CREATE INDEX IF NOT EXISTS pane_scrollback_sealed_saved_at ON pane_scrollback_sealed(saved_at);
   179	CREATE TRIGGER IF NOT EXISTS pane_scrollback_retired
   180	    BEFORE INSERT ON pane_scrollback
   181	BEGIN
   182	    SELECT RAISE(ABORT, 'saved terminal output is sealed since spec 055; this build cannot write it');
   183	END;
   184	```
   185	
   186	and, after the batch and in the same `IMMEDIATE` transaction, on every open, `DELETE FROM pane_scrollback`. The triggers `runs_refuse_update` and `runs_refuse_delete` (`:596-605`) are the precedent for a refusal living in the batch, and `reindex_annotations` (`:678-`), which runs outright on every open, is the precedent for a statement that is idempotent rather than counted. Once the old table is empty the delete does nothing.
   187	
   188	Why no version bump. Round 1 kept schema 3 because without it a schema-2 build could write plaintext again. The trigger is in the file, so neither a schema-2 build already running when this one opens the file nor one started afterwards can insert into `pane_scrollback`: its statement (`INSERT OR REPLACE`, `:2285`) fires `BEFORE INSERT` triggers and aborts. The bump's cost was that every schema-2 build refuses the whole workspace database (`FutureSchema`, `:186-200`), Blocks, Threads and history included, and with the trigger it buys nothing. The adoption argument (`:41-57`) is unchanged: nothing is dropped or renamed, and the table, index and trigger are in the batch, so a fresh file and an adopted one end with the same objects, which `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` (`:5353`) checks.
   189	
   190	Store API: `save_sealed_scrollback(pane_key, program, cwd, nonce, sealed)`; `load_sealed_scrollback(pane_key, program) -> Option<SealedRow { saved_at, nonce, sealed }>`, which keeps today's program filter; `any_sealed_scrollback() -> bool` for §4.2; `retain_sealed_scrollback(keep)` and `prune_sealed_scrollback(days)`, with the placeholder discipline of `:2323-2354`. The plaintext `save_scrollback` and `load_scrollback` are removed, and so are the old table's retain and prune, since the open-time delete empties it; the startup prune (`state.rs:1202-1206`) prunes the sealed table. Round 1 found no other reader of `pane_scrollback`.
   191	
   192	What is claimed about the plaintext an earlier build saved: its rows are deleted the first time this build opens the file, and no build can add one afterwards. Not claimed: that its bytes are gone. A page SQLite freed before the upgrade, a page this delete frees, and a WAL frame holding either stay until SQLite reuses the space; `VACUUM` run on the file while Tervin is closed removes them. A pane whose row was deleted says only that it is a new shell (US1 AS4), and Settings' restore row says that output saved before the seal was deleted.
   193	
   194	Tests, in the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` move to the sealed API; the UTF-8 tail-trim assertion moves to the host with the trim. New, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, and `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`.
   195	
   196	### 6. The output key (K2; window; with the Keychain review, round 2)
   197	
   198	`SavedPane` gains `outputKey?: string`: the key the pane's saved output is under. `buildSnapshot` writes `pane.restoreKey ?? id`; `parseSnapshot` keeps it only as a nonempty string and otherwise the pane's own id stands; `planRestore` sets `restoreKey` from `saved.outputKey ?? saved.id` (`session.ts:506`), so a restored pane inherits it; `saveSession` saves each pane under it and retains the snapshot's output keys (`store.ts:5472-5496`). If two panes would carry the same key, the first keeps it and the second uses its own id. `layouts.ts` classifies `outputKey` as `dropped` in `COMMITTED_PANE_FIELDS` (`:346`), so a committed layout never points at somebody's saved output. `SESSION_VERSION` does not move, for `backendId`'s reason.
   199	
   200	What follows: a pane keeps one row across any number of restarts. A run in which the key is unavailable saves no output and still writes a layout whose panes name the rows they came from, so the next launch that can read the key restores them. A pane held at a password prompt across a restart keeps its older row too, which today it loses.
   201	
   202	Tests: `a_restored_pane_saves_under_the_key_its_output_came_from` in `session.test.ts`, and `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `terminal-restore-copy.dom.test.tsx`, where `scrollback_save` refuses and a second restore from the snapshot just written asks for the original key.
   203	
   204	### 7. The resume (FR-009, FR-010; blocked on the IPC review, round 2)
   205	
   206	#### 7.1 What a launch records
   207	
   208	`Thread` (`crates/tervin-core/src/thread.rs:146-174`) gains `launch: Option<LaunchRecord>`, serde default `None`:
   209	
   210	```rust
   211	pub struct LaunchRecord {
   212	    pub profile_id: String,
   213	    pub profile_digest: String,   // SHA-256 (sha2) of the profile as loaded, serde_json

hook: PostToolUse
hook: PostToolUse
hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "nl -ba crates/block-engine/src/store.rs | sed -n '20,79p;138,160p;186,200p;251,308p;480,489p;585,724p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
    20	use tervin_core::{BlockId, PaneId, SessionId, ThreadId, Timestamp};
    21	
    22	/// Characters of output text kept on a summary row for preview.
    23	const PREVIEW_CHARS: usize = 2000;
    24	
    25	/// The schema this build writes, and the highest one it will open.
    26	///
    27	/// One was the first number, and it was one rather than a count back through the
    28	/// schema's history: nothing this project had written to disk recorded a `user_version`
    29	/// at all, so there was no earlier number for it to be distinct from.
    30	///
    31	/// **Two is phase 3's `runs.task_id` and `runs.spec_hash`, and the bump is about the
    32	/// seal rather than about the columns.** A column an older build cannot see is usually
    33	/// harmless, since it writes NULL into it and reads the rest positionally. These two are
    34	/// inside the hash chain. An older binary opening a file this one has written would
    35	/// recompute the seal of a row carrying a `task_id` without that field in the canonical
    36	/// form, find a digest that does not match, and tell its user the ledger has been
    37	/// tampered with. Refusing the file says the true thing instead, which is that this
    38	/// build is older than the one that wrote it.
    39	const SCHEMA_VERSION: i64 = 2;
    40	
    41	/// The version a database written before versioning existed is taken to be at.
    42	///
    43	/// Still one now that [`SCHEMA_VERSION`] is two, which is the moment this was a separate
    44	/// name for: a file nothing ever stamped was written by a build at schema 1, whatever
    45	/// the current build is at, and an ordered step numbered 2 would have to run on it.
    46	///
    47	/// **Adopting such a file is safe rather than optimistic, and the reason is in the
    48	/// schema's history.** By the time this number is used, the batch in
    49	/// [`Store::migrate`] has made it true: `CREATE TABLE IF NOT EXISTS` has supplied every
    50	/// table, index and trigger the file was missing, and `add_missing_columns` has
    51	/// supplied the one column that was ever added to a table after that table shipped.
    52	/// `git blame` over the batch says there is no third case: every other column in this
    53	/// schema was introduced in the same commit as the table holding it, and nothing has
    54	/// ever been dropped or renamed, so an installed database can only be *missing* schema
    55	/// objects and never hold one a fresh database lacks. That is asserted rather than
    56	/// trusted, in
    57	/// `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets`.
    58	const ADOPTED_VERSION: i64 = 1;
    59	
    60	/// Ordered steps that bring an older database forward, oldest first.
    61	///
    62	/// Empty, and the shape is what this is for. Most schema changes need no entry: a new
    63	/// table is one more `CREATE TABLE IF NOT EXISTS` in the batch, and a new column on an
    64	/// existing table is a row in `ADDED`. A step belongs here when neither of those can
    65	/// express the change, which in practice means a table that has to be rebuilt, a column
    66	/// whose stored meaning changed under it, or a backfill that must run once rather than
    67	/// on every open.
    68	///
    69	/// Such a change is written twice, in one commit: into the batch, so a fresh database
    70	/// is created holding it, and as an entry here, so a database that already exists is
    71	/// brought to it. [`SCHEMA_VERSION`] rises to the new step's number in the same commit
    72	/// or the step never runs, and the entries stay in ascending order because they are
    73	/// applied in slice order. `no_upgrade_step_is_numbered_above_the_schema_version` holds
    74	/// both halves of that.
    75	///
    76	/// A step runs only when the file's recorded version is below its number, so it runs at
    77	/// most once per database, and it runs in the same transaction as the version stamp so
    78	/// a failure leaves the file at the version it already had.
    79	const UPGRADES: &[(i64, &str)] = &[];
   138	    /// Open (and migrate) the database at `path`.
   139	    ///
   140	    /// Fails with [`StoreError::FutureSchema`] when the file was written by a newer
   141	    /// Tervin, and with [`StoreError::Busy`] when another connection held its write lock
   142	    /// past the busy timeout. Either way the migration wrote nothing: no step, no table,
   143	    /// index or column, no stamp. That is the migration's guarantee and not the whole
   144	    /// open's: `configure` runs before the lock is taken and can switch the file to WAL,
   145	    /// which persists, so a `Busy`, or a newer stamp found after `configure`, can follow a
   146	    /// journal-mode change. Only a newer stamp seen before `configure` leaves the file
   147	    /// untouched.
   148	    pub fn open(path: &Path) -> Result<Self> {
   149	        if let Some(parent) = path.parent() {
   150	            std::fs::create_dir_all(parent)?;
   151	        }
   152	        let mut conn = Connection::open(path)?;
   153	        // Before `configure`, not after: switching the journal mode rewrites the
   154	        // database header, and a file this build has decided it must not write to is
   155	        // one it must not write to for its own convenience either. `migrate` asks the
   156	        // same question again, which is not redundant — it is what makes the refusal a
   157	        // property of migrating rather than of the order of two lines in this function.
   158	        Self::refuse_a_future_schema(&conn, Some(path))?;
   159	        Self::configure(&conn)?;
   160	        Self::migrate(&mut conn, Some(path))?;
   186	    fn refuse_a_future_schema(conn: &Connection, path: Option<&Path>) -> Result<()> {
   187	        let found = Self::schema_version(conn)?;
   188	        if found <= SCHEMA_VERSION {
   189	            return Ok(());
   190	        }
   191	        let message = match path {
   192	            Some(path) => format!(
   193	                "This workspace database was written by a newer version of Tervin. It \
   194	                 records schema version {found}, and this build reads version \
   195	                 {SCHEMA_VERSION}. Opening it would risk destroying history this build \
   196	                 cannot see, so nothing was written to it. Update Tervin to the version \
   197	                 that wrote it, or move {} aside to start a new database.",
   198	                path.display()
   199	            ),
   200	            None => format!(
   251	    fn configure(conn: &Connection) -> Result<()> {
   252	        // WAL keeps reads from blocking while a Block is being written, which is
   253	        // what stops history queries stalling during heavy output.
   254	        conn.pragma_update(None, "journal_mode", "WAL")?;
   255	        conn.pragma_update(None, "synchronous", "NORMAL")?;
   256	        conn.pragma_update(None, "foreign_keys", "ON")?;
   257	        // Also how long `migrate` waits for its write lock when another connection holds
   258	        // it. Past it the open fails as `StoreError::Busy` having run nothing, because no
   259	        // wait can promise to outlast a migration of unbounded length.
   260	        conn.busy_timeout(std::time::Duration::from_secs(5))?;
   261	        Ok(())
   262	    }
   263	
   264	    /// Bring the database to [`SCHEMA_VERSION`], or refuse it.
   265	    ///
   266	    /// **All of it happens under one write lock, taken before the version is read.** The
   267	    /// app and a `tervin mcp` process open this file independently, and each used to read
   268	    /// the stamp and then write without a lock: a second opener could add a column the
   269	    /// first had just added, interleave its annotation reindex with the first one's, or,
   270	    /// being an older build that read the stamp before a newer one committed, write to a
   271	    /// file stamped beyond it. An immediate transaction makes a second opener wait for
   272	    /// the first, and everything below it reads the file as the first one left it. A
   273	    /// wait longer than the busy timeout `configure` sets fails as [`StoreError::Busy`]
   274	    /// before any statement has run.
   275	    ///
   276	    /// Then, in order, and the order is load-bearing. A stamp from a newer build is
   277	    /// refused again, now that nothing can change it. The version is read before the
   278	    /// batch, because the batch erases the evidence of what the file used to be. The
   279	    /// batch supplies everything a fresh database needs and everything an existing one
   280	    /// is missing, and the columns, indexes and annotation reindex after it run on every
   281	    /// open, a current file included: they are added without a version step, and the
   282	    /// reindex is what repairs an index an earlier race left doubled. Only the ordered
   283	    /// steps and the stamp are skipped on a current file. Every statement is inside the
   284	    /// one transaction, so a step that fails leaves a file at the version and the shape
   285	    /// it already had rather than one claiming a shape it does not have.
   286	    fn migrate(conn: &mut Connection, path: Option<&Path>) -> Result<()> {
   287	        Self::refuse_a_future_schema(conn, path)?;
   288	        let tx = conn
   289	            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
   290	            .map_err(|err| Self::named_if_busy(err, path))?;
   291	        Self::refuse_a_future_schema(&tx, path)?;
   292	        let stamped = Self::schema_version(&tx)?;
   293	        let from = Self::version_to_upgrade_from(&tx)?;
   294	
   295	        tx.execute_batch(
   296	            r#"
   297	            CREATE TABLE IF NOT EXISTS blocks (
   298	                id               TEXT PRIMARY KEY,
   299	                pane_id          TEXT NOT NULL,
   300	                session_id       TEXT NOT NULL,
   301	                thread_id        TEXT,
   302	                command          TEXT NOT NULL,
   303	                cwd              TEXT NOT NULL,
   304	                host             TEXT NOT NULL,
   305	                shell            TEXT,
   306	                project          TEXT,
   307	                started_at       TEXT NOT NULL,
   308	                ended_at         TEXT,
   480	            CREATE TABLE IF NOT EXISTS pane_scrollback (
   481	                pane_key   TEXT PRIMARY KEY,
   482	                saved_at   TEXT NOT NULL,
   483	                -- The command the pane was running. Restoring output from a different
   484	                -- program would put someone else's session on screen.
   485	                program    TEXT,
   486	                cwd        TEXT,
   487	                body       TEXT NOT NULL
   488	            );
   489	            CREATE INDEX IF NOT EXISTS pane_scrollback_saved ON pane_scrollback(saved_at);
   585	            -- that reports itself broken, which reads as tampering — the one thing this
   586	            -- table exists to be able to say truthfully.
   587	            --
   588	            -- So the database refuses. A statement that would change or remove a sealed
   589	            -- row aborts with a sentence rather than succeeding, and the code that tried
   590	            -- it fails loudly at the point of the mistake.
   591	            --
   592	            -- This is not a security boundary and must never be described as one:
   593	            -- anything that can write this file can also drop these triggers. It defends
   594	            -- the chain against Tervin's own future code, which is the realistic threat
   595	            -- to it.
   596	            CREATE TRIGGER IF NOT EXISTS runs_refuse_update
   597	                BEFORE UPDATE ON runs
   598	            BEGIN
   599	                SELECT RAISE(ABORT, 'the ledger is append-only: a sealed run cannot be changed');
   600	            END;
   601	            CREATE TRIGGER IF NOT EXISTS runs_refuse_delete
   602	                BEFORE DELETE ON runs
   603	            BEGIN
   604	                SELECT RAISE(ABORT, 'the ledger is append-only: a sealed run cannot be removed');
   605	            END;
   606	            "#,
   607	        )?;
   608	
   609	        Self::add_missing_columns(&tx)?;
   610	        // Schema 1 has neither attribution column until the addition above. These
   611	        // additive indexes also run on current files, without rewriting a sealed row.
   612	        tx.execute_batch(
   613	            "-- A Task's runs are read by exclusive sequence cursor, newest first.
   614	             CREATE INDEX IF NOT EXISTS runs_task_seq ON runs(task_id, seq);
   615	             -- A Spec-only filter must seek without scanning Tasks it did not name.
   616	             CREATE INDEX IF NOT EXISTS runs_spec_seq ON runs(spec_hash, seq);
   617	             -- Both filters together must not scan one attribution to find the other.
   618	             CREATE INDEX IF NOT EXISTS runs_task_spec_seq ON runs(task_id, spec_hash, seq);",
   619	        )?;
   620	        Self::reindex_annotations(&tx)?;
   621	
   622	        // No step and no stamp once the file already says it is current. `from` equals
   623	        // `stamped` on that path and every step is numbered at or below
   624	        // `SCHEMA_VERSION`, so no step could apply — and re-stamping a version that has
   625	        // not changed would write a header page on every launch for no reason.
   626	        if stamped != SCHEMA_VERSION {
   627	            Self::apply_upgrades(&tx, from, UPGRADES)?;
   628	            // The stamp is inside the transaction with the steps, so the two cannot
   629	            // disagree: a version recorded without the step that earns it is a database
   630	            // that will never be offered that step again.
   631	            tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
   632	        }
   633	        tx.commit()?;
   634	        Ok(())
   635	    }
   636	
   637	    /// [`StoreError::Busy`] for a lock still held when the busy timeout ran out, and the
   638	    /// error as it came for anything else.
   639	    fn named_if_busy(err: rusqlite::Error, path: Option<&Path>) -> StoreError {
   640	        match err {
   641	            rusqlite::Error::SqliteFailure(e, _) if e.code == rusqlite::ErrorCode::DatabaseBusy => {
   642	                StoreError::Busy {
   643	                    // An in-memory database has one connection, so this arm is unreachable
   644	                    // for it; SQLite's own name for one is what it would be called.
   645	                    path: path.map_or_else(|| PathBuf::from(":memory:"), Path::to_path_buf),
   646	                }
   647	            }
   648	            other => other.into(),
   649	        }
   650	    }
   651	
   652	    /// Run the steps a database at `from` has not had, in slice order.
   653	    ///
   654	    /// `steps` is a parameter rather than [`UPGRADES`] read directly, so the selection
   655	    /// can be exercised against steps that exist: that slice is empty, and a seam
   656	    /// nothing has ever run is a seam whose shape nobody knows. See
   657	    /// `an_ordered_step_runs_on_a_database_behind_it_and_never_on_one_that_is_not`.
   658	    fn apply_upgrades(conn: &Connection, from: i64, steps: &[(i64, &str)]) -> Result<()> {
   659	        for (version, sql) in steps {
   660	            if *version > from {
   661	                conn.execute_batch(sql)?;
   662	            }
   663	        }
   664	        Ok(())
   665	    }
   666	
   667	    /// Rebuild the annotation search index from the annotations themselves.
   668	    ///
   669	    /// Outright, on every open, and that is cheaper than it sounds: annotations are notes
   670	    /// somebody typed by hand a few lines at a time, so this table is tens of rows where
   671	    /// `blocks` is tens of thousands. Any scheme for working out which rows were missing
   672	    /// would be longer than the two statements and would have a state to get wrong.
   673	    ///
   674	    /// It is also the backfill. A database written before this index existed already
   675	    /// holds annotations, and they become findable at the next launch rather than only
   676	    /// the ones written from now on — which is the difference between a feature that
   677	    /// arrived and one that arrived for new notes.
   678	    fn reindex_annotations(conn: &Connection) -> Result<()> {
   679	        conn.execute_batch(
   680	            "DELETE FROM annotations_fts;
   681	             INSERT INTO annotations_fts (annotation_id, block_id, text)
   682	                  SELECT id, block_id, text FROM block_annotations;",
   683	        )?;
   684	        Ok(())
   685	    }
   686	
   687	    /// Add columns that were introduced after a database was first created.
   688	    ///
   689	    /// `CREATE TABLE IF NOT EXISTS` above does nothing to a table that already
   690	    /// exists, so a new column never reaches an installed database — the schema
   691	    /// would be right on a fresh machine and wrong on every upgrade. Adding it here
   692	    /// keeps both cases in step.
   693	    ///
   694	    /// This stays the home for a plain column addition even now that [`UPGRADES`]
   695	    /// exists, and the reason is that the two answer different questions. A row here is
   696	    /// checked against the table rather than against a number, so it is correct on a
   697	    /// database at any version and on one that has never had a version at all. That is
   698	    /// what makes [`ADOPTED_VERSION`] a true statement rather than a hopeful one: an
   699	    /// unstamped file is brought to the current shape by this function and the batch
   700	    /// above, before anything reads the version it is being given. An ordered step is
   701	    /// for a change this loop cannot express.
   702	    fn add_missing_columns(conn: &Connection) -> Result<()> {
   703	        // (table, column, definition)
   704	        const ADDED: &[(&str, &str, &str)] = &[
   705	            ("threads", "resume_id", "TEXT"),
   706	            // Phase 3, spec 8.3. `ALTER TABLE ADD COLUMN` puts each at the end, which is
   707	            // where the batch above puts them too, so an adopted database and a fresh
   708	            // one hold the same column order and the positional reader below is reading
   709	            // the same shape in both.
   710	            ("runs", "task_id", "TEXT"),
   711	            ("runs", "spec_hash", "TEXT"),
   712	        ];
   713	
   714	        // Both statements in this loop are built with `format!`, and the only thing
   715	        // that makes them safe is `ADDED` being string literals in this file. A name
   716	        // that arrived at runtime could not be rescued by binding it: `ALTER TABLE ?
   717	        // ADD COLUMN ...` is a syntax error, because SQLite binds values and never
   718	        // identifiers. So a column that has to be decided at run time is not a
   719	        // parameter — it is a lookup against a fixed list, resolved before it reaches
   720	        // either string.
   721	        for (table, column, definition) in ADDED {
   722	            // `{table}` is `ADDED.0`, a literal. This statement alone could bind it —
   723	            // `pragma_table_info(?)` does accept a parameter — but binding only here
   724	            // would leave the `ALTER TABLE` below taking the same name from the same

hook: PostToolUse
hook: PreToolUse Completed
exec
/bin/zsh -lc "nl -ba specs/055-restore-after-restart/plan.md | sed -n '55,69p;117,194p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
    55	### What 055 no longer does after this revision
    56	
    57	- Resume a Codex, ACP, local-model or Muse Thread, a Task's Thread from the board, or a Thread in a container. Each comes back as a row, as today.
    58	- Resume a Thread that was mid-turn. It reads as today: "did not survive the restart · was {doing}".
    59	- Resume a Thread that a build before 055 launched (no launch record), or under any profile but the one it started with, unchanged.
    60	- Show a resumed Thread's timeline from before the restart in its live view.
    61	- Say "after this Mac restarted".
    62	- Recover by itself from a key it cannot read: no deletion, no new key, until the person switches restore off and on.
    63	- Delete the Keychain item when restore is switched off.
    64	- Erase the bytes of output an earlier build saved in plaintext, or tell a pane after the upgrade that its earlier output was deleted.
    65	- Record the live Threads in the snapshot (FR-010's `SessionSnapshot.threads` is gone).
    66	
    67	### Mechanism that remains, each the smallest that meets its finding
    68	
    69	The insert trigger (S3); the resume id the drain writes, the permission mode registration and the mode command write, and the launch record (I3); the profile digest (I4); the canonical-directory and worktree checks (I5); the launch record cleared by stop, by the session's end and by a refusal, and the existing lock taken by forget (I6); the host registering a resumed Thread as idle (I7); the output key (K2); the host mutex and the add-only mint (K3); the encoding (K5).
   117	### 4. The seal (FR-006; blocked on the Keychain review, round 2)
   118	
   119	#### 4.1 Where it runs
   120	
   121	A new `crates/tervin-app/src/scrollback_seal.rs` owns the key and the cipher, and nothing else in the tree reads the key. `save_scrollback` (`commands.rs:8112-8136`) runs, in order: the password-prompt refusal (unchanged); the trim to the last 256 KiB at a UTF-8 boundary, moved from `Store::save_scrollback` (`crates/block-engine/src/store.rs:2265-2296`) because the store no longer sees text; the seal; `Store::save_sealed_scrollback`. `block-engine` has no crypto and is never handed the text.
   122	
   123	#### 4.2 The key
   124	
   125	One generic-password item: service `dev.tervin.app.scrollback` (the bundle identifier is `dev.tervin.app`, `crates/tervin-app/tauri.conf.json:5`), account `restore-key`, label "Tervin restored terminal output". It lives in the login keychain, which the add names with `kSecUseKeychain` and the read names with `kSecMatchSearchList`, so neither depends on the default keychain or the search list. Default access, which trusts the application that created the item (Q1 (a)). `kSecAttrSynchronizable` is not set and `kSecUseDataProtectionKeychain` is not used, so the item is a file-based login-keychain item that iCloud Keychain does not sync.
   126	
   127	For each run the host holds one `Mutex<SealState>`, shared by every load and save, so lookup, mint and first use are one critical section:
   128	
   129	- *Unknown*, at launch. The first load or save reads the item with `SecItemCopyMatching`. Found: *Ready*, holding the key.
   130	- *Not found, and `Store::any_sealed_scrollback()` answers false*: mint. 32 bytes from `getrandom`, then `SecItemAdd`, which never replaces an existing item. Success: *Ready*. `errSecDuplicateItem`: another process minted first; read again, once, and take its key. Any other status: *Unavailable*.
   131	- *Not found, and a sealed row exists*: *Unavailable*. The rows may belong to a keychain that is only unreachable now (K1), so nothing is deleted and no key is minted.
   132	- *Any other status* (Deny, Cancel, a locked keychain whose unlock dialog was dismissed, an unavailable volume): *Unavailable*, with macOS's message for the status from `SecCopyErrorMessageString`.
   133	
   134	*Unavailable* is final for the run: no second dialog, no mint, no deletion. Every save answers the refusal sentence; every load of an existing row answers `unreadable` with it (§8), and the pane draws it once: "Output saved before this launch was not opened: macOS did not give Tervin the key that sealed it ({macOS's message}). It is kept, and no output is being saved this run. If the key is gone for good, switch Restore off and on in Settings and relaunch to discard it." Settings' restore row says the same while it holds. Off, on and a relaunch is the explicit reset: off deletes every row (§4.4), so the next run finds no row and mints.
   135	
   136	In memory: the 32 bytes are read into a buffer Tervin owns, `ring::aead::LessSafeKey` is built from it, and the buffer is cleared with `zeroize`. That is all that is claimed: copies inside the Security framework and its FFI, `ring`'s expanded key, and the text itself in IPC and in the renderer are not wiped, and a key loaded at the start of a run stays usable for that run if the keychain locks later.
   137	
   138	#### 4.3 The cipher
   139	
   140	AES-256-GCM through `ring::aead::AES_256_GCM`, a fresh 96-bit nonce from `getrandom` for every seal, the full 16-byte tag, and the text handed back only after `open_in_place` authenticates it. The associated data is
   141	
   142	```
   143	b"tervin-restore-seal\x01"
   144	‖ u32 big-endian length of the output key ‖ the output key (UTF-8)
   145	‖ 0x00                                        when the row has no program
   146	  or 0x01 ‖ u32 big-endian length ‖ program   when it has one
   147	```
   148	
   149	so `(pane "p", program "x\0y")` and `(pane "p\0x", program "y")` differ, and `None` differs from `Some("")`. The row's program is compared before opening, as today, so a row saved for another program is absent rather than unreadable; a row whose tag fails is `unreadable` for that pane alone. Volume: round 1 counted about 12.6 million checkpoint seals a year for twelve continuously busy panes, against the 2^32 random-nonce limit per key, which is over three centuries at that rate.
   150	
   151	#### 4.4 Switching restore off
   152	
   153	The window's off branch (`store.ts:5436-5443`) calls `scrollbackRetain([])`, which deletes every sealed row; that branch runs on every save while restore is off, so a sealed row from a save that had already left the window when the switch moved is deleted by the next save, at the latest the first save of the next launch. The Keychain item is not deleted, so no key is ever retired and no row can name one. Settings, with restore off, says: "Saved output is deleted. Its key stays in your login keychain as 'Tervin restored terminal output' and opens nothing now; you can delete it in Keychain Access."
   154	
   155	#### 4.5 What is claimed, and the test that holds it
   156	
   157	Claimed: no code path writes the restore copy of a pane's output to disk unsealed, and none falls back to plaintext when the key is unavailable. Not claimed: Blocks (`blocks.output_inline`, `store.rs:763`), the layout in `workspaces`, and each sealed row's metadata (output key, program, directory, saved time) are plaintext, as before.
   158	
   159	`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`: a marker handed to `save_scrollback` directly, so no command ran and no Block holds it; loaded back through the same route `scrollback_load` takes, to prove it was saved; then the database file and its `-wal` read as bytes while the store's connection is still open, so a close-time checkpoint cannot hide a copy. Beside it: `a_row_moved_to_another_pane_does_not_open`, `a_key_that_cannot_be_read_keeps_the_rows_and_saves_nothing_this_run` (not found with rows, and a refused read), `two_first_saves_mint_one_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`.
   160	
   161	#### 4.6 The documents, in the same commit
   162	
   163	`SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true: one item in the login keychain; it protects the restore copy in a copy of the database whose holder does not also have the key (a backup or a migration can carry the keychain too); under Q1 (a) another process reading it gets a dialog, under (b) it would not; a changed build can ask at its first read, and Allow Once can ask again at a later launch; iCloud Keychain does not sync it; a key read at the start of a run stays usable for that run; Blocks, the layout and row metadata are readable; and output saved before the seal was deleted as rows, its bytes possibly still in the file's free space (§5).
   164	
   165	### 5. The schema (FR-007; blocked on the schema review, round 2)
   166	
   167	`SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. In the batch in `Store::migrate` (`store.rs:295-`), beside `pane_scrollback` (`:480-489`):
   168	
   169	```sql
   170	CREATE TABLE IF NOT EXISTS pane_scrollback_sealed (
   171	    pane_key  TEXT PRIMARY KEY,
   172	    saved_at  TEXT NOT NULL,
   173	    program   TEXT,
   174	    cwd       TEXT,
   175	    nonce     BLOB NOT NULL,
   176	    sealed    BLOB NOT NULL
   177	);
   178	CREATE INDEX IF NOT EXISTS pane_scrollback_sealed_saved_at ON pane_scrollback_sealed(saved_at);
   179	CREATE TRIGGER IF NOT EXISTS pane_scrollback_retired
   180	    BEFORE INSERT ON pane_scrollback
   181	BEGIN
   182	    SELECT RAISE(ABORT, 'saved terminal output is sealed since spec 055; this build cannot write it');
   183	END;
   184	```
   185	
   186	and, after the batch and in the same `IMMEDIATE` transaction, on every open, `DELETE FROM pane_scrollback`. The triggers `runs_refuse_update` and `runs_refuse_delete` (`:596-605`) are the precedent for a refusal living in the batch, and `reindex_annotations` (`:678-`), which runs outright on every open, is the precedent for a statement that is idempotent rather than counted. Once the old table is empty the delete does nothing.
   187	
   188	Why no version bump. Round 1 kept schema 3 because without it a schema-2 build could write plaintext again. The trigger is in the file, so neither a schema-2 build already running when this one opens the file nor one started afterwards can insert into `pane_scrollback`: its statement (`INSERT OR REPLACE`, `:2285`) fires `BEFORE INSERT` triggers and aborts. The bump's cost was that every schema-2 build refuses the whole workspace database (`FutureSchema`, `:186-200`), Blocks, Threads and history included, and with the trigger it buys nothing. The adoption argument (`:41-57`) is unchanged: nothing is dropped or renamed, and the table, index and trigger are in the batch, so a fresh file and an adopted one end with the same objects, which `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` (`:5353`) checks.
   189	
   190	Store API: `save_sealed_scrollback(pane_key, program, cwd, nonce, sealed)`; `load_sealed_scrollback(pane_key, program) -> Option<SealedRow { saved_at, nonce, sealed }>`, which keeps today's program filter; `any_sealed_scrollback() -> bool` for §4.2; `retain_sealed_scrollback(keep)` and `prune_sealed_scrollback(days)`, with the placeholder discipline of `:2323-2354`. The plaintext `save_scrollback` and `load_scrollback` are removed, and so are the old table's retain and prune, since the open-time delete empties it; the startup prune (`state.rs:1202-1206`) prunes the sealed table. Round 1 found no other reader of `pane_scrollback`.
   191	
   192	What is claimed about the plaintext an earlier build saved: its rows are deleted the first time this build opens the file, and no build can add one afterwards. Not claimed: that its bytes are gone. A page SQLite freed before the upgrade, a page this delete frees, and a WAL frame holding either stay until SQLite reuses the space; `VACUUM` run on the file while Tervin is closed removes them. A pane whose row was deleted says only that it is a new shell (US1 AS4), and Settings' restore row says that output saved before the seal was deleted.
   193	
   194	Tests, in the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` move to the sealed API; the UTF-8 tail-trim assertion moves to the host with the trim. New, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, and `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`.

hook: PostToolUse
hook: PostToolUse Completed
exec
/bin/zsh -lc "nl -ba specs/055-restore-after-restart/spec.md | sed -n '79,92p;148,165p;182,204p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
    79	### User Story 3 - The restore copy of a pane's output is sealed with a key in the Keychain, and never written in plaintext (Priority: P1) `[REVIEW: Keychain, schema]`
    80	
    81	**Independent Test**: `crates/tervin-app/tests/` against a real Keychain item in a throwaway file keychain made for the test (feasibility observed on this machine, plan.md "Testing"); the raw database file and its WAL read back as bytes.
    82	
    83	**Acceptance Scenarios**:
    84	
    85	1. **Given** a screen saved for restore through the save route, with no command run (so no Block holds it), **Then** it loads back, and neither the database file nor its WAL contains it in plaintext; the row holds a nonce and a ciphertext. This is a claim about the restore copy only: Blocks, the layout and each row's metadata are plaintext, as before.
    86	2. **Given** the key in the Keychain, **When** Tervin relaunches, **Then** the output is opened and drawn as US4 says.
    87	3. **Given** the key cannot be read, for any reason (the item is not found, the person pressed Deny, the keychain is locked and stays locked, its volume is unavailable), **Then** every row is kept, no key is made, no output is saved for the rest of this run, the layout is still saved with each pane naming the row it came from (FR-013), and each restored pane and Settings say why in macOS's words, once. Nothing is deleted and nothing is written in plaintext instead. The person discards rows that will never open by switching restore off and on and relaunching.
    88	4. **Given** no sealed row and no key, **Then** the first save makes one key; two saves at once make one key between them, and a second Tervin process minting at the same moment reads the first one's key rather than replacing it.
    89	5. **Given** restore switched off, **Then** every sealed row is deleted, including one from a save that was already on its way, by the next save at the latest. The key item is not deleted; Settings says it stays in the login keychain, opens nothing, and can be deleted in Keychain Access.
    90	6. **Given** a database an earlier build wrote plaintext output into, **When** this build opens it, **Then** those rows are deleted and no build, this one or an earlier one already running or started later, can write one again. The panes restore without that output and each says only that it is a new shell (US1 AS4); Settings' restore row says output saved before the seal was deleted, that its bytes can remain in the file's free space until reused, and that `VACUUM` on the file with Tervin closed removes them.
    91	
    92	### User Story 4 - Restored output reads as old (Priority: P2)
   148	
   149	## Requirements
   150	
   151	### Functional Requirements
   152	
   153	- **FR-001**: `buildSnapshot` keeps every pane but a tmux control-mode pane. A pane in which an agent was observed is kept like any other and records `agentSession: { runtimeId, sessionId }` from its Thread, each validated against `^[A-Za-z0-9._-]{1,128}$` on save and on read, and dropped otherwise. The restored pane has no `threadId`, so its new shell's Blocks are the person's.
   154	- **FR-002**: A pane that got a new shell (no supervisor handed it back) writes, below any restored output and its existing line, one line naming the new shell or program and the local time it was started, and, for an observed agent, US6's line. The existing `replayedBanner` text is unchanged.
   155	- **FR-003**: Restored output is written faint: dim is in force at its start and re-asserted after every SGR inside it, and reset after it. Nothing in it reaches the PTY or a `BlockBuilder`.
   156	- **FR-004**: **N = 2,000 lines and the bound is 256 KiB of serialised output per pane, both kept from today.** 2,000 lines is about forty screens of a fifty-row pane: what you were doing, not the whole day, which Blocks keep. Colourised output reaches 256 KiB before 2,000 lines (2,000 eighty-column lines are 160 KB before a single SGR), so the byte bound is the one that binds, and it bounds the launch: twelve panes read and open at most 3 MiB. Sealing adds a 12-byte nonce and a 16-byte tag to a row. Raising either multiplies both the launch read and the checkpoint's writes (FR-005), and nobody has asked for more.
   157	- **FR-005**: While restore is on, every pane that wrote output since the last checkpoint is saved every **30 seconds**, through the existing `saveSession` and `scrollback_save`, and no other pane's row is rewritten. 30 s bounds what an unclean restart loses to half a minute of output. It bounds the writes to 256 KiB per pane with new output per 30 s: one pane streaming a log continuously is at most about 30 MB an hour; nothing is written for an idle pane. Serialising a 2,000-line pane on the window's thread costs time that has not been measured (T013).
   158	- **FR-006**: `[REVIEW: Keychain]` The restore copy of a pane's output is sealed in the host before it reaches the store, with AES-256-GCM (`ring`, already in `Cargo.lock` through `rustls`) under a 256-bit key generated with `getrandom`, a random 96-bit nonce per seal and the full tag, and as associated data a versioned, length-prefixed encoding of the pane's output key and its program, with a tag for a program present or absent. The key is one generic-password item with a fixed account in the login keychain, which the read and the add name explicitly, through `objc2-security` (already in `Cargo.lock`). It is minted only when no sealed row exists, by an add that never replaces an item; lookup and mint are serialised in the host. Any failure to read it keeps every row, mints nothing and saves no output for the rest of the run. Tervin never deletes the item. No code path writes the restore copy to disk unsealed, and none falls back to plaintext.
   159	- **FR-007**: `[REVIEW: schema]` The workspace database stays at schema 2. Its additive batch gains the sealed table, its `saved_at` index, and a trigger that aborts every insert into the old `pane_scrollback`; the same transaction deletes every row left in `pane_scrollback`, on every open. Nothing is claimed about bytes earlier builds left in free pages or the WAL.
   160	- **FR-008**: `[REVIEW: IPC]` `scrollback_load` answers with the row's `saved_at` and, when a row exists and could not be opened, why; the window's line uses both.
   161	- **FR-009**: `[REVIEW: IPC]` A new `threads_resume_after_restart()`, called once by the window after it reads the stored Threads and only while restore is on, relaunches each Thread that qualifies (FR-010) under its own id, in its recorded directory, with its recorded resume id, profile, model, effort and permission mode, and no prompt, after the same `resolve_launch` checks a launch passes. It refuses, with a sentence, a Thread with no resume id, a profile that is gone, runs another runtime or has changed, and a directory that is gone, resolves elsewhere, or whose worktree Git no longer lists on its branch. It holds the lock `thread_stop` takes, and `thread_forget` takes it too.
   162	- **FR-010**: `[REVIEW: IPC]` The host decides which Threads qualify, from the Thread rows: a launch through `launch_thread` on Claude Code records `launch` (profile id, profile digest, model, effort, canonical directory); the drain records the session id; a confirmed permission-mode change is recorded; a stop, the session ending while Tervin runs, or a refusal clears `launch`. A Thread qualifies when it has `launch`, a session id, and a last recorded state of idle or completed. The snapshot records no Threads.
   163	- **FR-011**: No change to the PTY, the daemon or its protocol, the OSC scanner, Block capture, the shell-integration hooks, the rules engine, the approvals path, the ledger, the `threads` table's columns, or any adapter in `agent-runtime`. The live handback is untouched.
   164	- **FR-012**: Nothing in this feature sends anything off the machine, and nothing is typed into or submitted to a pane.
   165	- **FR-013**: `[REVIEW: Keychain]` A pane's saved output is kept under its output key, which a restored pane inherits from the pane it replaces, so a launch that saves no output still writes a layout whose panes name the rows they came from. A committed layout carries no output key.
   182	## Not claimed
   183	
   184	- **Running processes do not survive a reboot.** A command that was running is not run again; a pane says it is a new shell. Only a daemon keeps a process, and a daemon does not survive a reboot either.
   185	- **The layout is not sealed.** The snapshot in `workspaces` keeps each pane's directory, program, arguments and environment in plaintext, as today, and so do launch configurations in the same table (Q4).
   186	- **Blocks are not sealed.** Each command's output stays in the same database unencrypted (`blocks.output_inline`), as today. D1 seals the restore copy, not Tervin's history.
   187	- **A sealed row protects a copy of the database, and less than that against this login.** A copy of the file whose holder does not also have the Keychain cannot be read; a backup or a migration can carry the Keychain with it. A process running as the person, with the Keychain unlocked, can ask for the key; whether macOS asks first depends on Q1. A key read at the start of a run stays usable for that run if the Keychain locks later.
   188	- **Each sealed row's metadata is plaintext**: its output key, program, directory and saved time.
   189	- **Output an earlier build saved in plaintext is deleted as rows, not erased.** Its bytes, and copies in the WAL, can stay in the file's free space until SQLite reuses it; `VACUUM` on the file with Tervin closed removes them. A pane whose earlier output was deleted this way does not say so; Settings does.
   190	- **The key item outlives restore being switched off.** Tervin never deletes it; Keychain Access does.
   191	- **A key that cannot be read is not recovered from automatically.** The rows wait, and no output is saved, until the key can be read or the person switches restore off and on and relaunches.
   192	- **The output of the last 30 seconds before an unclean restart can be lost.**
   193	- **Whether Tervin opens after a restart is macOS's**, or a login item this spec does not add (Q3).
   194	- **A pane-held agent is not resumed in its pane** (Q2's default).
   195	- **Only Claude Code Threads started from the composer or a handoff are resumed.** Codex, ACP, local-model and Muse Threads, Threads a Task launched from the board, Threads in a container, and Threads a build before this one launched come back as rows (plan.md, I1 to I4). Codex's resume, which 027 US4.3 built and observed, is not wired to a restart in 055.
   196	- **A Thread that was mid-turn is not resumed**, so no turn is continued by an agent on its own.
   197	- **Whether a resumed Claude Code session found its conversation is not known until the next message.** Claude Code says nothing until it is prompted, and the adapter does not read the `initialize` answer as proof that the transcript loaded. The person's own `SessionStart` hooks run on the resume, as they do for `claude --resume` in a terminal.
   198	- **A resumed Thread's live timeline starts at the resume.** The timeline from before the restart is in the database and is not merged into the live view in 055; the first line says so.
   199	- **Every qualifying Thread is resumed however long it has been idle.** Stopping a Thread is what keeps it from coming back. Whether a ⌘Q quit leaves its Threads qualifying, as a crash does, has not been observed (tasks.md T026).
   200	- **Muse resume is unobserved**, and Muse is not launchable; nothing here changes either.
   201	- **The machine-restart wording is not built, and is out of 055.** The line says "after Tervin restarted", which is true whether or not the Mac did. Round 1 found that the proposed boot-time comparison can announce a reboot after a clock change in the same boot (plan.md, I8).
   202	
   203	## Decisions for the owner
   204	

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "nl -ba ui/src/lib/store.ts | sed -n '5390,5502p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
  5390	      return { markdownFile: openFiles[Math.max(0, at - 1)]!, openFiles };
  5391	    }),
  5392	  setCommandHistory: (commandHistoryOpen) => set({ commandHistoryOpen }),
  5393	  setDirectoryJump: (directoryJumpOpen) => set({ directoryJumpOpen }),
  5394	  setPasteHistory: (pasteHistoryOpen) => set({ pasteHistoryOpen }),
  5395	  setCompletionMenu: (completionMenu) => set({ completionMenu }),
  5396	  setReference: (referenceOpen) => set({ referenceOpen }),
  5397	  setProfileMenu: (profileMenuOpen) => set({ profileMenuOpen }),
  5398	
  5399	  markBootstrapped: () => set({ bootstrapped: true }),
  5400	  setHandoff: (pendingHandoff) =>
  5401	    // See the declaration: text arriving drops the record, an emptied slot does not.
  5402	    set(pendingHandoff === null ? { pendingHandoff } : { pendingHandoff, preparedHandoff: null }),
  5403	
  5404	  // Every field at once. See the declaration for why a briefing cannot stay with the
  5405	  // Thread it summarises, and `preparedHandoff` for why its record is kept beside it
  5406	  // rather than read back out of the words.
  5407	  // Sending is not here and does not need to be: the composer empties its own draft as
  5408	  // the prompt goes, and an empty draft is what `setComposerDraft` reads as "there is no
  5409	  // briefing in this box any more". One rule with one writer, rather than a second call
  5410	  // at every site that sends.
  5411	  prepareHandoff: (pendingHandoff, prepared = null) =>
  5412	    set({ pendingHandoff, preparedHandoff: prepared, activeThreadId: null }),
  5413	
  5414	  // ------------------------------------------------------------------ panes
  5415	
  5416	  saveSession: async (serialisePane) => {
  5417	    const state = get();
  5418	    // Nothing is written until startup has said what this window holds, and this is the
  5419	    // only guard that covers both writers: the debounced effect in `App.tsx` and the
  5420	    // `pagehide` flush beside it.
  5421	    //
  5422	    // The bug it closes. `App`'s startup chain loads the appearance, waits on seven IPC
  5423	    // refreshes, and only then restores the session; the save is debounced 1200ms behind
  5424	    // a change to the layout, and the layout changes when the store initialises. On a
  5425	    // debug build the chain is slower than the debounce, so the timer fired while `tabs`
  5426	    // was still empty, `buildSnapshot` described an empty window, and that was written
  5427	    // over `last-session` — which `restoreSession`, a moment later, then read and
  5428	    // correctly found nothing in. The window opened one fresh pane in the project root
  5429	    // and said nothing, because from its point of view there was nothing to say. The
  5430	    // user's panes were gone, and a save is what deleted them.
  5431	    //
  5432	    // Refusing an *empty* snapshot would have been the smaller change and the wrong one:
  5433	    // closing the last tab is a state `closeTab` calls "the empty state, not a broken
  5434	    // one", and a window left that way has to come back that way.
  5435	    if (!state.bootstrapped) return;
  5436	    if (!state.appearance.restoreSession) {
  5437	      // Switched off: forget what was already saved rather than leaving a stale layout
  5438	      // and old terminal output on disk indefinitely.
  5439	      await Promise.all([
  5440	        api.workspaceSave(SESSION_ID, "Last session", "").catch(() => {}),
  5441	        api.scrollbackRetain([]).catch(() => {}),
  5442	      ]);
  5443	      return;
  5444	    }
  5445	
  5446	    const snapshot = buildSnapshot(state, new Date().toISOString());
  5447	    try {
  5448	      await api.workspaceSave(SESSION_ID, "Last session", JSON.stringify(snapshot));
  5449	    } catch {
  5450	      // A failed save costs the next restore, not this session. Not worth a notice.
  5451	      return;
  5452	    }
  5453	
  5454	    // Each pane's visible history, keyed by the id the snapshot recorded.
  5455	    await Promise.all(
  5456	      snapshot.panes.map(async (saved) => {
  5457	        // A pane reading input it does not echo is at a password prompt, and its screen
  5458	        // is the one screen that must not reach the database. Skipped before it is
  5459	        // serialised rather than only refused at the other end — the host refuses it
  5460	        // too, and both are wanted: this one keeps the text out of an IPC payload, and
  5461	        // that one is the last point before the write and knows the pane's real state.
  5462	        //
  5463	        // The cost is stated rather than hidden: this pane keeps whatever row the last
  5464	        // save left, so a restore brings back an older screen. The pane says it is
  5465	        // holding a password prompt while it holds one, which is where the reason is
  5466	        // readable — a capture that stops without saying so is a capability claim in
  5467	        // reverse.
  5468	        if (state.panes[saved.id]?.secureInput) return;
  5469	        const body = serialisePane(saved.id);
  5470	        if (!body) return;
  5471	        await api
  5472	          .scrollbackSave(
  5473	            saved.id,
  5474	            state.panes[saved.id]?.backendId ?? null,
  5475	            saved.program ?? null,
  5476	            saved.cwd || null,
  5477	            body,
  5478	          )
  5479	          .catch(() => {});
  5480	      }),
  5481	    );
  5482	    // Panes that are gone should not keep their output. Done after the save so a pane
  5483	    // still in the snapshot is never caught by it.
  5484	    //
  5485	    // A pane's `restoreKey` is kept alongside its own id, and that is not tidiness: a
  5486	    // save runs shortly after a restore — the restore *is* a layout change — and a pane
  5487	    // reads the output it is restoring from a moment later still. Retaining only the
  5488	    // new ids deleted the row the pane was about to read, so a restore that was merely
  5489	    // slow became a restore with nothing to show and no way back. One generation is
  5490	    // held at most: the next restart gives each pane a new key and drops the last.
  5491	    const live = Object.values(state.panes)
  5492	      .map((pane) => pane.restoreKey)
  5493	      .filter((key): key is string => Boolean(key));
  5494	    await api
  5495	      .scrollbackRetain([...new Set([...snapshot.panes.map((p) => p.id), ...live])])
  5496	      .catch(() => {});
  5497	  },
  5498	
  5499	  renameThread: async (threadId, title) => {
  5500	    // The host trims and bounds, and answers with what it stored — so the row is set from
  5501	    // that answer rather than from what was typed. A control that showed a name the
  5502	    // record does not hold is the same defect as a stale one, arrived at from the other

hook: PostToolUse
exec
/bin/zsh -lc "nl -ba specs/055-restore-after-restart/spec.md | sed -n '182,201p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
   182	## Not claimed
   183	
   184	- **Running processes do not survive a reboot.** A command that was running is not run again; a pane says it is a new shell. Only a daemon keeps a process, and a daemon does not survive a reboot either.
   185	- **The layout is not sealed.** The snapshot in `workspaces` keeps each pane's directory, program, arguments and environment in plaintext, as today, and so do launch configurations in the same table (Q4).
   186	- **Blocks are not sealed.** Each command's output stays in the same database unencrypted (`blocks.output_inline`), as today. D1 seals the restore copy, not Tervin's history.
   187	- **A sealed row protects a copy of the database, and less than that against this login.** A copy of the file whose holder does not also have the Keychain cannot be read; a backup or a migration can carry the Keychain with it. A process running as the person, with the Keychain unlocked, can ask for the key; whether macOS asks first depends on Q1. A key read at the start of a run stays usable for that run if the Keychain locks later.
   188	- **Each sealed row's metadata is plaintext**: its output key, program, directory and saved time.
   189	- **Output an earlier build saved in plaintext is deleted as rows, not erased.** Its bytes, and copies in the WAL, can stay in the file's free space until SQLite reuses it; `VACUUM` on the file with Tervin closed removes them. A pane whose earlier output was deleted this way does not say so; Settings does.
   190	- **The key item outlives restore being switched off.** Tervin never deletes it; Keychain Access does.
   191	- **A key that cannot be read is not recovered from automatically.** The rows wait, and no output is saved, until the key can be read or the person switches restore off and on and relaunches.
   192	- **The output of the last 30 seconds before an unclean restart can be lost.**
   193	- **Whether Tervin opens after a restart is macOS's**, or a login item this spec does not add (Q3).
   194	- **A pane-held agent is not resumed in its pane** (Q2's default).
   195	- **Only Claude Code Threads started from the composer or a handoff are resumed.** Codex, ACP, local-model and Muse Threads, Threads a Task launched from the board, Threads in a container, and Threads a build before this one launched come back as rows (plan.md, I1 to I4). Codex's resume, which 027 US4.3 built and observed, is not wired to a restart in 055.
   196	- **A Thread that was mid-turn is not resumed**, so no turn is continued by an agent on its own.
   197	- **Whether a resumed Claude Code session found its conversation is not known until the next message.** Claude Code says nothing until it is prompted, and the adapter does not read the `initialize` answer as proof that the transcript loaded. The person's own `SessionStart` hooks run on the resume, as they do for `claude --resume` in a terminal.
   198	- **A resumed Thread's live timeline starts at the resume.** The timeline from before the restart is in the database and is not merged into the live view in 055; the first line says so.
   199	- **Every qualifying Thread is resumed however long it has been idle.** Stopping a Thread is what keeps it from coming back. Whether a ⌘Q quit leaves its Threads qualifying, as a crash does, has not been observed (tasks.md T026).
   200	- **Muse resume is unobserved**, and Muse is not launchable; nothing here changes either.
   201	- **The machine-restart wording is not built, and is out of 055.** The line says "after Tervin restarted", which is true whether or not the Mac did. Round 1 found that the proposed boot-time comparison can announce a reboot after a clock change in the same boot (plan.md, I8).

hook: PostToolUse
exec
/bin/zsh -lc "nl -ba crates/tervin-app/src/commands.rs | sed -n '8083,8185p'; nl -ba crates/tervin-app/src/state.rs | sed -n '1180,1224p'; nl -ba crates/tervin-app/src/mcp_server.rs | sed -n '629,661p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
  8083	    state: State<'_, Arc<AppState>>,
  8084	    pane_key: String,
  8085	    pane_id: Option<String>,
  8086	    program: Option<String>,
  8087	    cwd: Option<String>,
  8088	    body: String,
  8089	) -> Result<()> {
  8090	    let state = Arc::clone(&state);
  8091	    blocking(move || save_scrollback(&state, &pane_key, pane_id.as_deref(), program, cwd, &body))
  8092	        .await
  8093	}
  8094	
  8095	/// The body of [`scrollback_save`], reachable without a webview.
  8096	///
  8097	/// Separated for the reason [`resolve_request`] is: the gate below is a security
  8098	/// decision, and a decision only a `#[tauri::command]` can reach is a decision no test
  8099	/// can drive. `tests/secure_input_capture.rs` calls this one with a real `AppState`, a
  8100	/// real database and a real pane at a real password prompt.
  8101	///
  8102	/// **The refusal is the slice.** A serialised pane buffer is the pane's screen, and the
  8103	/// screen of a pane that is reading a password is the one screen Tervin must not put in
  8104	/// SQLite. The window declines to serialise it as well — see `store.ts`'s `saveSession`
  8105	/// — and this is the second lock on the same door, here because it is the last point
  8106	/// before the write and the only one that knows the pane's real state.
  8107	///
  8108	/// What is *lost* when this refuses, stated because it is a real cost: that pane keeps
  8109	/// whatever row the previous save left, so restoring it brings back an older screen than
  8110	/// the one on the display. The pane says it is holding a password prompt while it holds
  8111	/// one, which is where a user can see the reason.
  8112	pub fn save_scrollback(
  8113	    state: &Arc<AppState>,
  8114	    pane_key: &str,
  8115	    pane_id: Option<&str>,
  8116	    program: Option<String>,
  8117	    cwd: Option<String>,
  8118	    body: &str,
  8119	) -> Result<()> {
  8120	    if let Some(pane_id) = pane_id {
  8121	        if state.is_secure_input(&PaneId::from(pane_id.to_string())) {
  8122	            return Err(CommandError::new(
  8123	                "scrollback_save",
  8124	                "this pane is reading input it does not echo (a password prompt), so its \
  8125	                 screen was not saved. The previously saved screen is untouched, and \
  8126	                 saving resumes when the prompt is answered.",
  8127	            ));
  8128	        }
  8129	    }
  8130	    state
  8131	        .store
  8132	        .save_scrollback(pane_key, program.as_deref(), cwd.as_deref(), body)
  8133	        .map_err(CommandError::from)
  8134	}
  8135	
  8136	/// Load a pane's saved output.
  8137	///
  8138	/// Returns nothing when the pane is now running a different program, so a shell's history
  8139	/// cannot be restored into an SSH session.
  8140	#[tauri::command]
  8141	pub async fn scrollback_load(
  8142	    state: State<'_, Arc<AppState>>,
  8143	    pane_key: String,
  8144	    program: Option<String>,
  8145	) -> Result<Option<String>> {
  8146	    let store = state.store.clone();
  8147	    blocking(move || {
  8148	        store
  8149	            .load_scrollback(&pane_key, program.as_deref())
  8150	            .map_err(CommandError::from)
  8151	    })
  8152	    .await
  8153	}
  8154	
  8155	/// Forget saved output for panes the session no longer contains.
  8156	///
  8157	/// Called after a session is saved, so closing a pane stops its output being kept. An
  8158	/// empty list clears everything, which is what turning session restore off must do.
  8159	#[tauri::command]
  8160	pub async fn scrollback_retain(
  8161	    state: State<'_, Arc<AppState>>,
  8162	    pane_keys: Vec<String>,
  8163	) -> Result<usize> {
  8164	    let store = state.store.clone();
  8165	    blocking(move || {
  8166	        store
  8167	            .retain_scrollback(&pane_keys)
  8168	            .map_err(CommandError::from)
  8169	    })
  8170	    .await
  8171	}
  8172	
  8173	#[tauri::command]
  8174	pub async fn workspace_save(
  8175	    state: State<'_, Arc<AppState>>,
  8176	    id: String,
  8177	    name: String,
  8178	    json: String,
  8179	) -> Result<()> {
  8180	    let store = state.store.clone();
  8181	    blocking(move || {
  8182	        store
  8183	            .save_workspace(&id, &name, &json)
  8184	            .map_err(CommandError::from)
  8185	    })
  1180	        // useful for years, while a transcript is large and stops being useful quickly.
  1181	        let retention = store
  1182	            .kv_get(RETENTION_KEY)
  1183	            .ok()
  1184	            .flatten()
  1185	            .and_then(|v| v.parse::<u32>().ok())
  1186	            .unwrap_or(DEFAULT_RETENTION_DAYS);
  1187	        let mut notices = Vec::new();
  1188	        // The registry exists before the state that owns it, because the first task
  1189	        // Tervin performs is the prune immediately below.
  1190	        let tasks = crate::tasks::Tasks::new();
  1191	        let handoff_snapshots = crate::handoff_snapshots::HandoffSnapshots::default();
  1192	        if retention > 0 {
  1193	            match crate::tasks::prune_history(&tasks, &store, &handoff_snapshots, retention) {
  1194	                Ok(0) => {}
  1195	                Ok(removed) => {
  1196	                    tracing::info!("pruned {removed} agent events older than {retention} days")
  1197	                }
  1198	                Err(e) => notices.push(format!(
  1199	                    "Could not prune old agent history: {e}. Nothing was lost."
  1200	                )),
  1201	            }
  1202	            // Saved terminal output ages out on the same window. It is bulkier than an
  1203	            // event and is raw output, so keeping it longer than the transcripts it sits
  1204	            // beside would be the wrong way round.
  1205	            if let Err(e) = store.prune_scrollback(retention) {
  1206	                tracing::warn!("could not prune saved scrollback: {e}");
  1207	            }
  1208	        }
  1209	
  1210	        let (profiles, profile_error) = ProfileConfig::load();
  1211	        if let Some(err) = profile_error {
  1212	            notices.push(err);
  1213	        }
  1214	        // Write the file on first run so there is something to edit.
  1215	        if !ProfileConfig::path().exists() {
  1216	            if let Err(e) = profiles.save() {
  1217	                notices.push(format!("Could not write the agent profile file: {e}"));
  1218	            }
  1219	        }
  1220	
  1221	        // Terminal profiles, the same way: read at startup, written on first run so the
  1222	        // file exists to be edited, and a parse failure reported rather than swallowed.
  1223	        let (terminal_profiles, terminal_error) = TerminalProfileConfig::load();
  1224	        if let Some(err) = terminal_error {
   629	/// configured.
   630	///
   631	/// The database is opened read-write rather than read-only, because answering is
   632	/// recorded — an outside caller is a named actor in the Ledger. That is also why this
   633	/// cannot run while the workspace holds the same file for writing on some platforms; a
   634	/// failure to open is reported to the client as a refusal rather than a crash.
   635	pub fn run_subcommand(args: &[String]) -> Option<i32> {
   636	    let (first, rest) = args.split_first()?;
   637	    if first != crate::cli::WORD_MCP {
   638	        return None;
   639	    }
   640	    // No verbs and no flags. A word after `mcp` is a typo for nothing, and carrying on
   641	    // past it would serve a client that thinks it asked for something else.
   642	    if !rest.is_empty() {
   643	        eprintln!(
   644	            "tervin mcp takes no arguments; an MCP client speaks to it over stdin and stdout."
   645	        );
   646	        return Some(crate::cli::EXIT_USAGE);
   647	    }
   648	
   649	    let store = match Store::open(&tervin_core::paths::workspace_db()) {
   650	        Ok(store) => store,
   651	        Err(e) => {
   652	            eprintln!("tervin mcp: could not open the workspace database: {e}");
   653	            return Some(crate::cli::EXIT_FAILED);
   654	        }
   655	    };
   656	    if !enabled(&store) {
   657	        // On stderr and refused, rather than served empty. A client told nothing has run
   658	        // would conclude the machine had done nothing; a client told the server is off
   659	        // can say so to the person who configured it.
   660	        eprintln!("{SWITCHED_OFF}");
   661	        return Some(crate::cli::EXIT_FAILED);

hook: PostToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
exec
/bin/zsh -lc "nl -ba crates/block-engine/src/store.rs | sed -n '2258,2355p;5320,5406p;5559,5584p;6076,6198p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
  2258	    pub const MAX_SCROLLBACK_BYTES: usize = 256 * 1024;
  2259	
  2260	    /// Save a pane's output.
  2261	    ///
  2262	    /// Over-long text is trimmed from the *front*, keeping the end: the newest output
  2263	    /// is what a restored pane should show, and cutting the tail would restore a
  2264	    /// screen that stops mid-session.
  2265	    pub fn save_scrollback(
  2266	        &self,
  2267	        pane_key: &str,
  2268	        program: Option<&str>,
  2269	        cwd: Option<&str>,
  2270	        body: &str,
  2271	    ) -> Result<()> {
  2272	        let trimmed = if body.len() > Self::MAX_SCROLLBACK_BYTES {
  2273	            let mut start = body.len() - Self::MAX_SCROLLBACK_BYTES;
  2274	            // Never split a multi-byte character; the result is written to a terminal.
  2275	            while start < body.len() && !body.is_char_boundary(start) {
  2276	                start += 1;
  2277	            }
  2278	            &body[start..]
  2279	        } else {
  2280	            body
  2281	        };
  2282	
  2283	        let conn = self.conn.lock();
  2284	        conn.execute(
  2285	            "INSERT OR REPLACE INTO pane_scrollback (pane_key, saved_at, program, cwd, body)
  2286	             VALUES (?1, ?2, ?3, ?4, ?5)",
  2287	            params![
  2288	                pane_key,
  2289	                rfc3339(&tervin_core::now()),
  2290	                program,
  2291	                cwd,
  2292	                trimmed
  2293	            ],
  2294	        )?;
  2295	        Ok(())
  2296	    }
  2297	
  2298	    /// Load a pane's saved output, if it was running the same program.
  2299	    ///
  2300	    /// The program is checked rather than trusted: a saved session is keyed by pane id,
  2301	    /// and restoring a shell's history into what is now an SSH session — or an agent's
  2302	    /// TUI — would show output that never belonged to it.
  2303	    pub fn load_scrollback(&self, pane_key: &str, program: Option<&str>) -> Result<Option<String>> {
  2304	        let conn = self.conn.lock();
  2305	        let row: Option<(Option<String>, String)> = conn
  2306	            .query_row(
  2307	                "SELECT program, body FROM pane_scrollback WHERE pane_key = ?1",
  2308	                params![pane_key],
  2309	                |r| Ok((r.get(0)?, r.get(1)?)),
  2310	            )
  2311	            .optional()?;
  2312	        Ok(match row {
  2313	            Some((saved_program, body)) if saved_program.as_deref() == program => Some(body),
  2314	            _ => None,
  2315	        })
  2316	    }
  2317	
  2318	    /// Forget saved output for panes that no longer exist in the saved session.
  2319	    ///
  2320	    /// Without this the table grows for the lifetime of the install, holding output from
  2321	    /// panes closed months ago — which is both waste and a needless amount of old
  2322	    /// terminal output sitting on disk.
  2323	    pub fn retain_scrollback(&self, keep: &[String]) -> Result<usize> {
  2324	        let conn = self.conn.lock();
  2325	        if keep.is_empty() {
  2326	            return Ok(conn.execute("DELETE FROM pane_scrollback", [])?);
  2327	        }
  2328	        // The only thing interpolated is a run of `?` characters, and the length of
  2329	        // that run comes from `keep.len()` — a count, computed here, never text from
  2330	        // the caller. Every pane key is bound below through `params_from_iter`.
  2331	        // Inlining the keys to save the binds would look harmless, because a pane key
  2332	        // is a short internal string; it is also stored data read back off disk, so
  2333	        // that version of this line would let the database decide what statement runs
  2334	        // against it.
  2335	        let placeholders = std::iter::repeat_n("?", keep.len())
  2336	            .collect::<Vec<_>>()
  2337	            .join(",");
  2338	        let sql = format!("DELETE FROM pane_scrollback WHERE pane_key NOT IN ({placeholders})");
  2339	        let params = rusqlite::params_from_iter(keep.iter());
  2340	        Ok(conn.execute(&sql, params)?)
  2341	    }
  2342	
  2343	    /// Drop saved output older than the retention window.
  2344	    pub fn prune_scrollback(&self, days: u32) -> Result<usize> {
  2345	        if days == 0 {
  2346	            return Ok(0);
  2347	        }
  2348	        let cutoff = tervin_core::now() - chrono::Duration::days(days as i64);
  2349	        let conn = self.conn.lock();
  2350	        Ok(conn.execute(
  2351	            "DELETE FROM pane_scrollback WHERE saved_at < ?1",
  2352	            params![rfc3339(&cutoff)],
  2353	        )?)
  2354	    }
  2355	
  5320	    }
  5321	
  5322	    #[test]
  5323	    fn an_existing_versionless_database_is_adopted_rather_than_treated_as_empty() {
  5324	        let dir = tempfile::tempdir().unwrap();
  5325	        let path = dir.path().join("workspace.db");
  5326	
  5327	        // A database as every installed Tervin left it: the current tables, and no
  5328	        // version stamp at all because nothing wrote one.
  5329	        let id = {
  5330	            let store = Store::open(&path).unwrap();
  5331	            stored_block(&store, "cargo test")
  5332	        };
  5333	        stamp(&path, 0);
  5334	        assert_eq!(stamped_version(&path), 0, "the fixture did not take");
  5335	
  5336	        let store = Store::open(&path).unwrap();
  5337	        assert_eq!(
  5338	            stamped_version(&path),
  5339	            SCHEMA_VERSION,
  5340	            "a versionless database was not adopted"
  5341	        );
  5342	        // Adoption has to be a stamp and nothing else. A scheme that treated an
  5343	        // unstamped file as empty would be free to recreate it, and this is the row
  5344	        // that would be gone.
  5345	        assert!(
  5346	            store.get_block(&id).unwrap().is_some(),
  5347	            "adopting the database lost what was in it"
  5348	        );
  5349	        assert_eq!(store.count_blocks().unwrap(), 1);
  5350	    }
  5351	
  5352	    #[test]
  5353	    fn the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets() {
  5354	        // The claim `ADOPTED_VERSION` rests on, checked instead of assumed: after an
  5355	        // open, a database that predates the version stamp is not merely readable, it
  5356	        // is the same shape as one created from nothing. If it were not, the stamp
  5357	        // would be a build asserting a schema the file does not have, which is the
  5358	        // failure this whole scheme exists to prevent rather than cause.
  5359	        let dir = tempfile::tempdir().unwrap();
  5360	
  5361	        let old = dir.path().join("old.db");
  5362	        {
  5363	            let conn = Connection::open(&old).unwrap();
  5364	            conn.execute_batch(OLD_SCHEMA).unwrap();
  5365	        }
  5366	        drop(Store::open(&old).unwrap());
  5367	
  5368	        let fresh = dir.path().join("fresh.db");
  5369	        drop(Store::open(&fresh).unwrap());
  5370	
  5371	        let (old, fresh) = (shape(&old), shape(&fresh));
  5372	        // A `shape` that read nothing would agree with itself, and this comparison
  5373	        // would be two empty maps passing. Named objects rather than a count, so a
  5374	        // future rename fails here rather than sliding under a threshold: `blocks` is
  5375	        // an ordinary table, `blocks_fts` is a virtual one, `runs_refuse_update` is a
  5376	        // trigger, and `blocks_branch` is an index, which is every kind the batch
  5377	        // creates.
  5378	        for object in [
  5379	            "table blocks",
  5380	            "table blocks_fts",
  5381	            "index blocks_branch",
  5382	            "trigger runs_refuse_update",
  5383	        ] {
  5384	            assert!(fresh.contains_key(object), "`shape` did not read {object}");
  5385	        }
  5386	        assert!(
  5387	            fresh["table blocks"].contains(&"artifacts".to_string()),
  5388	            "`shape` read no columns"
  5389	        );
  5390	
  5391	        assert_eq!(
  5392	            old, fresh,
  5393	            "an adopted database is not the shape a fresh one is"
  5394	        );
  5395	    }
  5396	
  5397	    #[test]
  5398	    fn a_database_from_a_newer_build_is_refused_rather_than_opened() {
  5399	        let dir = tempfile::tempdir().unwrap();
  5400	        let path = dir.path().join("workspace.db");
  5401	        drop(Store::open(&path).unwrap());
  5402	        stamp(&path, SCHEMA_VERSION + 1);
  5403	
  5404	        // `let Err(..)` rather than `expect_err`, which would need `Store: Debug`.
  5405	        let Err(err) = Store::open(&path) else {
  5406	            panic!("a database from a newer build was opened");
  5559	    fn no_upgrade_step_is_numbered_above_the_schema_version() {
  5560	        // Vacuous while `UPGRADES` is empty, and written for the commit that adds the
  5561	        // first entry. A step numbered above `SCHEMA_VERSION` would never run, because
  5562	        // `migrate` returns early on a file already stamped at the current version; one
  5563	        // out of order would run after a later step. Both are silent, and both produce
  5564	        // a database that says it has a shape it does not have.
  5565	        let mut previous = 0;
  5566	        for (version, _) in UPGRADES {
  5567	            assert!(
  5568	                *version > previous,
  5569	                "upgrade step {version} is not after step {previous}"
  5570	            );
  5571	            assert!(
  5572	                *version <= SCHEMA_VERSION,
  5573	                "upgrade step {version} is above SCHEMA_VERSION ({SCHEMA_VERSION}), so it \
  5574	                 would never run"
  5575	            );
  5576	            previous = *version;
  5577	        }
  5578	        assert_eq!(
  5579	            previous.max(SCHEMA_VERSION),
  5580	            SCHEMA_VERSION,
  5581	            "the newest upgrade step and SCHEMA_VERSION have to agree"
  5582	        );
  5583	    }
  5584	
  6076	
  6077	/// Saved terminal output for restoring a pane.
  6078	#[cfg(test)]
  6079	mod scrollback_tests {
  6080	    use super::*;
  6081	
  6082	    #[test]
  6083	    fn round_trips_output_for_the_same_program() {
  6084	        let store = Store::open_in_memory().unwrap();
  6085	        store
  6086	            .save_scrollback("pane_1", Some("/bin/zsh"), Some("/proj"), "$ ls\nsrc\n")
  6087	            .unwrap();
  6088	        assert_eq!(
  6089	            store.load_scrollback("pane_1", Some("/bin/zsh")).unwrap(),
  6090	            Some("$ ls\nsrc\n".to_string())
  6091	        );
  6092	    }
  6093	
  6094	    #[test]
  6095	    fn refuses_to_restore_output_from_a_different_program() {
  6096	        // A saved session is keyed by pane id, and ids are reused across runs. Restoring
  6097	        // a local shell's history into what is now an SSH session would put output on
  6098	        // screen that never belonged to it — and on a remote host, that is misleading in
  6099	        // a way that matters.
  6100	        let store = Store::open_in_memory().unwrap();
  6101	        store
  6102	            .save_scrollback("pane_1", Some("/bin/zsh"), None, "local output")
  6103	            .unwrap();
  6104	
  6105	        assert_eq!(store.load_scrollback("pane_1", Some("ssh")).unwrap(), None);
  6106	        assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
  6107	    }
  6108	
  6109	    #[test]
  6110	    fn an_ssh_panes_output_is_not_returned_to_a_plain_shell_with_the_same_key() {
  6111	        // The other direction, and the one that matters once the hook can be installed
  6112	        // on a remote host: a pane that was `ssh build-server-07` last run holds a local
  6113	        // shell this run, and the remote's output — its prompt, its paths, its hostname —
  6114	        // must not appear in it. Pane ids are reused across runs, so the program is the
  6115	        // only thing standing between the two.
  6116	        //
  6117	        // Carrying the integration marker to a host (spec 04.4) added an *argument* to
  6118	        // `ssh`, not a program, so this key is unchanged by it. Anyone widening the key
  6119	        // to make a restore more forgiving should fail here first.
  6120	        let store = Store::open_in_memory().unwrap();
  6121	        let remote = "build-server-07% systemctl status tervin";
  6122	        store
  6123	            .save_scrollback("pane_1", Some("ssh"), None, remote)
  6124	            .unwrap();
  6125	
  6126	        assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
  6127	        assert_eq!(
  6128	            store.load_scrollback("pane_1", Some("/bin/zsh")).unwrap(),
  6129	            None
  6130	        );
  6131	        // And it does still come back to the pane it belongs to. Without this the
  6132	        // refusal above could be a broken restore rather than a guard.
  6133	        assert_eq!(
  6134	            store.load_scrollback("pane_1", Some("ssh")).unwrap(),
  6135	            Some(remote.to_string())
  6136	        );
  6137	    }
  6138	
  6139	    #[test]
  6140	    fn a_plain_shell_pane_is_matched_by_its_absent_program() {
  6141	        // A pane with no explicit program is the user's default shell. `None` has to
  6142	        // match `None`, or an ordinary pane would never restore.
  6143	        let store = Store::open_in_memory().unwrap();
  6144	        store
  6145	            .save_scrollback("pane_1", None, None, "output")
  6146	            .unwrap();
  6147	        assert_eq!(
  6148	            store.load_scrollback("pane_1", None).unwrap(),
  6149	            Some("output".to_string())
  6150	        );
  6151	    }
  6152	
  6153	    #[test]
  6154	    fn over_long_output_keeps_the_end_and_stays_valid_utf8() {
  6155	        let store = Store::open_in_memory().unwrap();
  6156	        // Multi-byte, so a byte-wise trim would split a character and produce output
  6157	        // that renders as a replacement glyph in the restored pane.
  6158	        let filler = "é".repeat(Store::MAX_SCROLLBACK_BYTES);
  6159	        let body = format!("{filler}THE-NEWEST-LINE");
  6160	        store.save_scrollback("pane_1", None, None, &body).unwrap();
  6161	
  6162	        let loaded = store.load_scrollback("pane_1", None).unwrap().unwrap();
  6163	        assert!(loaded.len() <= Store::MAX_SCROLLBACK_BYTES);
  6164	        // The newest output is what a restored pane should show; cutting the tail would
  6165	        // restore a screen that stops mid-session.
  6166	        assert!(
  6167	            loaded.ends_with("THE-NEWEST-LINE"),
  6168	            "the end of the output was discarded"
  6169	        );
  6170	        // Valid UTF-8 by construction — `String` would not have survived otherwise, but
  6171	        // assert the boundary was respected rather than relying on that.
  6172	        assert!(!loaded.starts_with('\u{FFFD}'));
  6173	    }
  6174	
  6175	    #[test]
  6176	    fn saving_again_replaces_rather_than_accumulates() {
  6177	        let store = Store::open_in_memory().unwrap();
  6178	        store
  6179	            .save_scrollback("pane_1", None, None, "first")
  6180	            .unwrap();
  6181	        store
  6182	            .save_scrollback("pane_1", None, None, "second")
  6183	            .unwrap();
  6184	        assert_eq!(
  6185	            store.load_scrollback("pane_1", None).unwrap(),
  6186	            Some("second".to_string())
  6187	        );
  6188	    }
  6189	
  6190	    #[test]
  6191	    fn retaining_drops_panes_that_are_no_longer_in_the_session() {
  6192	        let store = Store::open_in_memory().unwrap();
  6193	        for key in ["a", "b", "c"] {
  6194	            store.save_scrollback(key, None, None, "x").unwrap();
  6195	        }
  6196	
  6197	        let removed = store
  6198	            .retain_scrollback(&["a".to_string(), "c".to_string()])

hook: PostToolUse
exec
/bin/zsh -lc "rg -n --text 'pane_scrollback|save_scrollback\\(|load_scrollback\\(|retain_scrollback\\(|prune_scrollback\\(|fn (workspace_)?db_path|libsqlite3-sys|rusqlite' crates/block-engine crates/tervin-app Cargo.toml Cargo.lock" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
Cargo.lock:392: "rusqlite",
Cargo.lock:2538:name = "libsqlite3-sys"
Cargo.lock:3733:name = "rusqlite"
Cargo.lock:3742: "libsqlite3-sys",
Cargo.lock:4907: "rusqlite",
Cargo.lock:4954: "rusqlite",
crates/block-engine/src/store.rs:18:use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Row};
crates/block-engine/src/store.rs:84:    Sqlite(#[from] rusqlite::Error),
crates/block-engine/src/store.rs:289:            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
crates/block-engine/src/store.rs:480:            CREATE TABLE IF NOT EXISTS pane_scrollback (
crates/block-engine/src/store.rs:489:            CREATE INDEX IF NOT EXISTS pane_scrollback_saved ON pane_scrollback(saved_at);
crates/block-engine/src/store.rs:639:    fn named_if_busy(err: rusqlite::Error, path: Option<&Path>) -> StoreError {
crates/block-engine/src/store.rs:641:            rusqlite::Error::SqliteFailure(e, _) if e.code == rusqlite::ErrorCode::DatabaseBusy => {
crates/block-engine/src/store.rs:887:        let mut binds: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
crates/block-engine/src/store.rs:1115:        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
crates/block-engine/src/store.rs:1140:        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
crates/block-engine/src/store.rs:1161:        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
crates/block-engine/src/store.rs:1172:    /// afterwards. Live scrollback has nothing of the kind. `pane_scrollback` holds one
crates/block-engine/src/store.rs:1396:        let mut binds: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
crates/block-engine/src/store.rs:1445:        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
crates/block-engine/src/store.rs:1792:        let params = rusqlite::params_from_iter(ids.iter().map(|id| id.as_str()));
crates/block-engine/src/store.rs:2265:    pub fn save_scrollback(
crates/block-engine/src/store.rs:2285:            "INSERT OR REPLACE INTO pane_scrollback (pane_key, saved_at, program, cwd, body)
crates/block-engine/src/store.rs:2303:    pub fn load_scrollback(&self, pane_key: &str, program: Option<&str>) -> Result<Option<String>> {
crates/block-engine/src/store.rs:2307:                "SELECT program, body FROM pane_scrollback WHERE pane_key = ?1",
crates/block-engine/src/store.rs:2323:    pub fn retain_scrollback(&self, keep: &[String]) -> Result<usize> {
crates/block-engine/src/store.rs:2326:            return Ok(conn.execute("DELETE FROM pane_scrollback", [])?);
crates/block-engine/src/store.rs:2338:        let sql = format!("DELETE FROM pane_scrollback WHERE pane_key NOT IN ({placeholders})");
crates/block-engine/src/store.rs:2339:        let params = rusqlite::params_from_iter(keep.iter());
crates/block-engine/src/store.rs:2344:    pub fn prune_scrollback(&self, days: u32) -> Result<usize> {
crates/block-engine/src/store.rs:2351:            "DELETE FROM pane_scrollback WHERE saved_at < ?1",
crates/block-engine/src/store.rs:2398:        let map = |r: &Row<'_>| -> rusqlite::Result<(String, i64, String, String)> {
crates/block-engine/src/store.rs:2404:                .collect::<rusqlite::Result<_>>()?,
crates/block-engine/src/store.rs:2407:                .collect::<rusqlite::Result<_>>()?,
crates/block-engine/src/store.rs:2620:) -> Result<(String, Vec<rusqlite::types::Value>)> {
crates/block-engine/src/store.rs:2637:        binds.push(rusqlite::types::Value::Text(task_id.as_str().to_string()));
crates/block-engine/src/store.rs:2641:        binds.push(rusqlite::types::Value::Text(spec_hash.to_string()));
crates/block-engine/src/store.rs:2645:        binds.push(rusqlite::types::Value::Integer(before_seq));
crates/block-engine/src/store.rs:2653:    binds.push(rusqlite::types::Value::Integer(i64::from(limit)));
crates/block-engine/src/store.rs:2666:fn run_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<crate::run::SealedRun> {
crates/block-engine/src/store.rs:2856:fn prompt_hit(row: &rusqlite::Row<'_>) -> rusqlite::Result<PromptHit> {
crates/block-engine/src/store.rs:2920:fn row_to_block(row: &Row<'_>) -> rusqlite::Result<Block> {
crates/block-engine/src/store.rs:2965:fn row_to_summary(row: &Row<'_>) -> rusqlite::Result<BlockSummary> {
crates/block-engine/src/store.rs:3033:    conn: &rusqlite::Connection,
crates/block-engine/src/store.rs:3348:                .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:3731:                .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:3816:                .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:4550:            .collect::<rusqlite::Result<Vec<String>>>()
crates/block-engine/src/store.rs:4835:            .collect::<rusqlite::Result<Vec<String>>>()
crates/block-engine/src/store.rs:5290:            .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:5304:                .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:5531:                .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:5794:            .collect::<rusqlite::Result<Vec<_>>>()
crates/block-engine/src/store.rs:5812:            .collect::<rusqlite::Result<BTreeMap<_, _>>>()
crates/block-engine/src/store.rs:6086:            .save_scrollback("pane_1", Some("/bin/zsh"), Some("/proj"), "$ ls\nsrc\n")
crates/block-engine/src/store.rs:6089:            store.load_scrollback("pane_1", Some("/bin/zsh")).unwrap(),
crates/block-engine/src/store.rs:6102:            .save_scrollback("pane_1", Some("/bin/zsh"), None, "local output")
crates/block-engine/src/store.rs:6105:        assert_eq!(store.load_scrollback("pane_1", Some("ssh")).unwrap(), None);
crates/block-engine/src/store.rs:6106:        assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
crates/block-engine/src/store.rs:6123:            .save_scrollback("pane_1", Some("ssh"), None, remote)
crates/block-engine/src/store.rs:6126:        assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
crates/block-engine/src/store.rs:6128:            store.load_scrollback("pane_1", Some("/bin/zsh")).unwrap(),
crates/block-engine/src/store.rs:6134:            store.load_scrollback("pane_1", Some("ssh")).unwrap(),
crates/block-engine/src/store.rs:6145:            .save_scrollback("pane_1", None, None, "output")
crates/block-engine/src/store.rs:6148:            store.load_scrollback("pane_1", None).unwrap(),
crates/block-engine/src/store.rs:6160:        store.save_scrollback("pane_1", None, None, &body).unwrap();
crates/block-engine/src/store.rs:6162:        let loaded = store.load_scrollback("pane_1", None).unwrap().unwrap();
crates/block-engine/src/store.rs:6179:            .save_scrollback("pane_1", None, None, "first")
crates/block-engine/src/store.rs:6182:            .save_scrollback("pane_1", None, None, "second")
crates/block-engine/src/store.rs:6185:            store.load_scrollback("pane_1", None).unwrap(),
crates/block-engine/src/store.rs:6194:            store.save_scrollback(key, None, None, "x").unwrap();
crates/block-engine/src/store.rs:6198:            .retain_scrollback(&["a".to_string(), "c".to_string()])
crates/block-engine/src/store.rs:6201:        assert!(store.load_scrollback("a", None).unwrap().is_some());
crates/block-engine/src/store.rs:6202:        assert!(store.load_scrollback("b", None).unwrap().is_none());
crates/block-engine/src/store.rs:6203:        assert!(store.load_scrollback("c", None).unwrap().is_some());
crates/block-engine/src/store.rs:6211:        store.save_scrollback("a", None, None, "x").unwrap();
crates/block-engine/src/store.rs:6212:        assert_eq!(store.retain_scrollback(&[]).unwrap(), 1);
crates/block-engine/src/store.rs:6213:        assert!(store.load_scrollback("a", None).unwrap().is_none());
crates/block-engine/src/store.rs:6219:        store.save_scrollback("recent", None, None, "x").unwrap();
crates/block-engine/src/store.rs:6222:        assert_eq!(store.prune_scrollback(30).unwrap(), 0);
crates/block-engine/src/store.rs:6226:        assert_eq!(store.prune_scrollback(0).unwrap(), 0);
crates/block-engine/src/store.rs:6227:        assert!(store.load_scrollback("recent", None).unwrap().is_some());
crates/block-engine/src/store.rs:6233:        assert_eq!(store.load_scrollback("never-seen", None).unwrap(), None);
crates/tervin-app/src/tasks.rs:442:        // drop the table, which is a rusqlite dependency this crate does not have. The
crates/tervin-app/src/state.rs:1205:            if let Err(e) = store.prune_scrollback(retention) {
crates/tervin-app/src/commands.rs:8091:    blocking(move || save_scrollback(&state, &pane_key, pane_id.as_deref(), program, cwd, &body))
crates/tervin-app/src/commands.rs:8112:pub fn save_scrollback(
crates/tervin-app/src/commands.rs:8132:        .save_scrollback(pane_key, program.as_deref(), cwd.as_deref(), body)
crates/tervin-app/src/commands.rs:8149:            .load_scrollback(&pane_key, program.as_deref())
crates/tervin-app/src/commands.rs:8167:            .retain_scrollback(&pane_keys)
crates/tervin-app/src/commands.rs:12005:    /// `threads`, `audit`, `workspaces`, `pane_scrollback`, `saved_commands`,
crates/block-engine/src/lib.rs:425:            let conn = rusqlite::Connection::open(&path).unwrap();
crates/block-engine/Cargo.toml:19:rusqlite = { version = "0.40.1", features = ["bundled"] }
crates/tervin-app/Cargo.toml:189:rusqlite = { version = "0.40.1", features = ["bundled"] }
crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3:143:            )+? indexsqlite_autoindex_events_1events	      ~99�tableannotations_fts_configannotations_fts_configCREATE TABLE 'annotations_fts_config'(k PRIMARY KEY, v) WITHOUT ROWID�;;�tableannotations_fts_docsizeannotations_fts_docsizeCREATE TABLE 'annotations_fts_docsize'(id INTEGER PRIMARY KEY, sz BLOB)�;;�!tableannotations_fts_contentannotations_fts_contentCREATE TABLE 'annotations_fts_content'(id INTEGER PRIMARY KEY, c0, c1, c2)�33�Gtableannotations_fts_idxannotations_fts_idxCREATE TABLE 'annotations_fts_idx'(seg=/Q+ indexsqlite_autoindex_pane_scrollback_1pane_scrollback/�r,!!�/tableworkspacesworkspaces,CREATE TABLE workspaces (
crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3:211:            );2O) indexsqlite_autoindex_saved_commands_1saved_commands3       p07+�indexpane_scrollback_savedpane_scrollback1CREATE INDEX pane_scrollback_saved ON pane_scrollback(saved_at)=/Q+ indexsqlite_autoindex_pane_scrollback_1pane_scrollback/�7.++�%tablepane_scrollbackpane_scrollback.CREATE TABLE pane_scrollback (
crates/tervin-app/tests/secure_input_capture.rs:375:        let refused = save_scrollback(
crates/tervin-app/tests/secure_input_capture.rs:394:                .load_scrollback("restore-key", None)
crates/tervin-app/tests/secure_input_capture.rs:408:        save_scrollback(
crates/tervin-app/tests/secure_input_capture.rs:421:                .load_scrollback("restore-key", None)
crates/tervin-app/tests/secure_input_capture.rs:447:        save_scrollback(
crates/tervin-app/tests/secure_input_capture.rs:460:                .load_scrollback("other-key", None)
crates/tervin-app/tests/scrollback_isolation.rs:55:        .save_scrollback("pane_1", Some(&ssh.program), None, remote)
crates/tervin-app/tests/scrollback_isolation.rs:61:            .load_scrollback("pane_1", Some(&shell.program))
crates/tervin-app/tests/scrollback_isolation.rs:68:    assert_eq!(store.load_scrollback("pane_1", None).unwrap(), None);
crates/tervin-app/tests/scrollback_isolation.rs:72:        store.load_scrollback("pane_1", Some(&ssh.program)).unwrap(),
crates/tervin-app/tests/scrollback_isolation.rs:112:        .save_scrollback("pane_1", Some(&build.program), None, "on build-server-07")
crates/tervin-app/tests/scrollback_isolation.rs:118:            .load_scrollback("pane_2", Some(&staging.program))
crates/tervin-app/tests/scrollback_isolation.rs:126:            .load_scrollback("pane_1", Some(&staging.program))
crates/tervin-app/tests/insights_series.rs:46:        rusqlite::Connection::open(self.dir.path().join("board.sqlite3"))

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "command -v python3 sqlite3; rg -n -A 9 '"'^name = "(rusqlite|libsqlite3-sys)"'"' Cargo.lock; ls -d ~/.cargo/registry/src/*/{rusqlite-0.40.1,libsqlite3-sys-*}" in /Users/quintinbotes/Projects/tervin-restore
 exited 1 in 0ms:
/usr/bin/python3
/usr/bin/sqlite3
2538:name = "libsqlite3-sys"
2539-version = "0.38.2"
2540-source = "registry+https://github.com/rust-lang/crates.io-index"
2541-checksum = "f1d20bef17f513b9b3004532233187769cd072d790971f4e4da0e346eb6401e8"
2542-dependencies = [
2543- "cc",
2544- "pkg-config",
2545- "vcpkg",
2546-]
2547-
--
3733:name = "rusqlite"
3734-version = "0.40.2"
3735-source = "registry+https://github.com/rust-lang/crates.io-index"
3736-checksum = "23f2a97da3e3873c73cb2a2e71b35c40ff95e0b1eefa8d72d8499a6928c3b5b3"
3737-dependencies = [
3738- "bitflags 2.13.1",
3739- "fallible-iterator",
3740- "fallible-streaming-iterator",
3741- "hashlink",
3742- "libsqlite3-sys",
zsh:1: no matches found: /Users/quintinbotes/.cargo/registry/src/*/rusqlite-0.40.1

hook: PostToolUse
exec
/bin/zsh -lc "rg -n 'saveSession\\(|restoreSession|scrollbackRetain\\(' ui/src/App.tsx ui/src/lib/store.ts ui/src/surfaces/settings/appearance.tsx" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
ui/src/surfaces/settings/appearance.tsx:537:          on={a.restoreSession}
ui/src/surfaces/settings/appearance.tsx:538:          onChange={(restoreSession) => {
ui/src/surfaces/settings/appearance.tsx:539:            s.setAppearance({ restoreSession });
ui/src/surfaces/settings/appearance.tsx:542:            if (!restoreSession) {
ui/src/surfaces/settings/appearance.tsx:548:          label={a.restoreSession ? "Reopening the last session" : "Starting with one empty pane"}
ui/src/App.tsx:580:      // pane back for it. Not part of `restoreSession` either — that is gated on a
ui/src/App.tsx:619:      const restored = await s.restoreSession((saved) => ({
ui/src/App.tsx:942:  const restoreEnabled = useWorkspace((st) => st.appearance.restoreSession);
ui/src/App.tsx:946:      void useWorkspace.getState().saveSession(serialisePane);
ui/src/App.tsx:959:      if (serialise) void useWorkspace.getState().saveSession(serialise);
ui/src/App.tsx:974:    const flush = () => void useWorkspace.getState().saveSession(serialisePane);
ui/src/lib/store.ts:1174:  restoreSession: boolean;
ui/src/lib/store.ts:1423:  restoreSession: true,
ui/src/lib/store.ts:3307:   * False from the moment the module loads until `restoreSession` has answered and, if it
ui/src/lib/store.ts:3327:   * Separate from `restoreSession` on purpose: that is gated on a setting about panes,
ui/src/lib/store.ts:3347:  restoreSession: (
ui/src/lib/store.ts:5075:  // `SnapshotSource` has no `surface` field, and `restoreSession` writes `tabs`, `panes`,
ui/src/lib/store.ts:5427:    // over `last-session` — which `restoreSession`, a moment later, then read and
ui/src/lib/store.ts:5436:    if (!state.appearance.restoreSession) {
ui/src/lib/store.ts:5441:        api.scrollbackRetain([]).catch(() => {}),
ui/src/lib/store.ts:5495:      .scrollbackRetain([...new Set([...snapshot.panes.map((p) => p.id), ...live])])
ui/src/lib/store.ts:5592:    // `restoreSession`: that is gated on the session-restore setting and on there being
ui/src/lib/store.ts:5656:  restoreSession: async (freshPane) => {
ui/src/lib/store.ts:5657:    if (!get().appearance.restoreSession) return false;

hook: PostToolUse
exec
/bin/zsh -lc "rg -n -a -g '"'!*.sqlite3'"' 'pane_scrollback|wipe_workspace|forget_workspace|workspace_db\\(' crates/block-engine crates/tervin-app | rg -v '/store.rs:61[0-9]{2}:'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
crates/tervin-app/src/state.rs:1162:        let store = Arc::new(Store::open(&tervin_core::paths::workspace_db())?);
crates/block-engine/src/store.rs:480:            CREATE TABLE IF NOT EXISTS pane_scrollback (
crates/block-engine/src/store.rs:489:            CREATE INDEX IF NOT EXISTS pane_scrollback_saved ON pane_scrollback(saved_at);
crates/block-engine/src/store.rs:1172:    /// afterwards. Live scrollback has nothing of the kind. `pane_scrollback` holds one
crates/block-engine/src/store.rs:2285:            "INSERT OR REPLACE INTO pane_scrollback (pane_key, saved_at, program, cwd, body)
crates/block-engine/src/store.rs:2307:                "SELECT program, body FROM pane_scrollback WHERE pane_key = ?1",
crates/block-engine/src/store.rs:2326:            return Ok(conn.execute("DELETE FROM pane_scrollback", [])?);
crates/block-engine/src/store.rs:2338:        let sql = format!("DELETE FROM pane_scrollback WHERE pane_key NOT IN ({placeholders})");
crates/block-engine/src/store.rs:2351:            "DELETE FROM pane_scrollback WHERE saved_at < ?1",
crates/tervin-app/src/mcp_server.rs:649:    let store = match Store::open(&tervin_core::paths::workspace_db()) {
crates/tervin-app/src/commands.rs:12005:    /// `threads`, `audit`, `workspaces`, `pane_scrollback`, `saved_commands`,

hook: PostToolUse
exec
/bin/zsh -lc "rg -n -i 'retain|prune|retention|switch|restore off|deleted|vacuum|pending|downgrad' specs/055-restore-after-restart/{plan,spec,tasks}.md" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
specs/055-restore-after-restart/plan.md:26:| S1 | P1. Plaintext a prune freed before the upgrade stays on the freelist; the step's `DELETE` finds no row and cannot reach it | narrowed | 055 no longer claims that the bytes of output saved before the seal are gone from the file. It deletes the rows and makes the old table refuse every insert; it runs no `VACUUM` and sets no `secure_delete`. What the person sees: Settings' restore row and SECURITY.md say that output saved before the seal was deleted as rows, that its bytes can stay in the database file's free space until SQLite reuses it, and that running `VACUUM` on the file while Tervin is closed removes them. | §5; spec US3 AS6, Not claimed |
specs/055-restore-after-restart/plan.md:27:| S2 | P1. The version stamp commits before `wal_checkpoint(TRUNCATE)` succeeds, and the next open sees version 3 and skips the step | narrowed | There is no version stamp and no step: `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The delete runs on every open inside `migrate`'s transaction, where it does nothing once the table is empty, so no open can skip it. 055 makes no claim about the WAL, so nothing waits on or verifies a checkpoint and no cleanup-pending flag is kept. | §5 |
specs/055-restore-after-restart/plan.md:29:| S4 | P2. A pane whose plaintext row the upgrade deleted cannot say why its output is missing | narrowed | No per-pane notice, and the migration records nothing. On the first launch after the upgrade a pane comes back with no earlier output and says only that it is a new shell, with the time (US1 AS4); Settings' restore row says that output saved before the seal was deleted. | §5; spec US3 AS6 |
specs/055-restore-after-restart/plan.md:48:| K1 | P1. `errSecItemNotFound` can come from a keychain that is only unavailable, and point 5 then deletes rows that could still be opened | narrowed | No automatic deletion and no replacement key on any status. Every failure to read the key (not found, Deny, locked, anything else) means the same thing for the rest of the run: the rows are kept, no key is minted, no output is saved, and the pane and Settings say so in macOS's words. The read and the add name the login keychain explicitly. A key is minted only when no sealed row exists. Discarding rows that will never open again is the person's act: Restore off, on, and a relaunch. | §4.2 |
specs/055-restore-after-restart/plan.md:49:| K2 | P2. A launch where the key is refused rewrites the layout with new pane ids, so the next launch looks for rows that do not exist and the kept rows are retained away | changed; window, small | Rows are keyed by a pane's output key, which a restored pane inherits (`SavedPane.outputKey`), and no longer by the pane id each restart replaces. A run that saves no output still writes a layout whose panes name the rows they came from, and retain keeps those rows. With no purge on any key failure (K1), a later lookup never reads as ordinary absence. | §6 |
specs/055-restore-after-restart/plan.md:50:| K3 | P2. Two first saves can mint two keys; a crash between the add and recording the id leaves an untracked item | changed; less mechanism than round 1 | One fixed account and no key id in `kv`. Lookup and mint run under one host mutex shared by loads and saves; the mint is an add that never replaces, and `errSecDuplicateItem` means another process minted first, whose key is then read. With one account there is no pending id to record, and no item a crash can leave untracked. | §4.2 |
specs/055-restore-after-restart/plan.md:51:| K4 | P2. Switching restore off can leave a row sealed under a deleted key; an empty retain list during normal saving retires the key | narrowed | Tervin never deletes the key item. Switching restore off deletes every row, and each save while it is off deletes again, which removes a row from a save that had already left the window. No key is retired, so no row can name a retired key. Settings says the item stays in the login keychain as "Tervin restored terminal output", opens nothing once the rows are gone, and can be deleted in Keychain Access. | §4.4 |
specs/055-restore-after-restart/plan.md:62:- Recover by itself from a key it cannot read: no deletion, no new key, until the person switches restore off and on.
specs/055-restore-after-restart/plan.md:63:- Delete the Keychain item when restore is switched off.
specs/055-restore-after-restart/plan.md:64:- Erase the bytes of output an earlier build saved in plaintext, or tell a pane after the upgrade that its earlier output was deleted.
specs/055-restore-after-restart/plan.md:103:`TerminalPane.tsx` keeps `outputSinceCheckpoint: Set<string>` beside `handlesByPane`. The two output callbacks that feed a snapshot pane (the spawn's at `:4103-4106` and the attach's at `:3950-3953`) add the store's pane id to it; a tmux control-mode pane is never in a snapshot and is not marked. `checkpointSerialiser()` takes the set and empties it, returning `null` when it was empty and otherwise a serialiser that answers `serialisePane(id)` for a marked pane and `null` for every other. `saveSession` already skips a pane whose serialiser answers `null` (`store.ts:5454-5455`), so an idle pane's row is not rewritten; the snapshot, which is small, is written as on every save, and `scrollbackRetain` keeps every row the snapshot names. `App.tsx` runs it every `CHECKPOINT_MS = 30_000` beside the debounced save, while restore is on.
specs/055-restore-after-restart/plan.md:131:- *Not found, and a sealed row exists*: *Unavailable*. The rows may belong to a keychain that is only unreachable now (K1), so nothing is deleted and no key is minted.
specs/055-restore-after-restart/plan.md:134:*Unavailable* is final for the run: no second dialog, no mint, no deletion. Every save answers the refusal sentence; every load of an existing row answers `unreadable` with it (§8), and the pane draws it once: "Output saved before this launch was not opened: macOS did not give Tervin the key that sealed it ({macOS's message}). It is kept, and no output is being saved this run. If the key is gone for good, switch Restore off and on in Settings and relaunch to discard it." Settings' restore row says the same while it holds. Off, on and a relaunch is the explicit reset: off deletes every row (§4.4), so the next run finds no row and mints.
specs/055-restore-after-restart/plan.md:151:#### 4.4 Switching restore off
specs/055-restore-after-restart/plan.md:153:The window's off branch (`store.ts:5436-5443`) calls `scrollbackRetain([])`, which deletes every sealed row; that branch runs on every save while restore is off, so a sealed row from a save that had already left the window when the switch moved is deleted by the next save, at the latest the first save of the next launch. The Keychain item is not deleted, so no key is ever retired and no row can name one. Settings, with restore off, says: "Saved output is deleted. Its key stays in your login keychain as 'Tervin restored terminal output' and opens nothing now; you can delete it in Keychain Access."
specs/055-restore-after-restart/plan.md:159:`the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext`: a marker handed to `save_scrollback` directly, so no command ran and no Block holds it; loaded back through the same route `scrollback_load` takes, to prove it was saved; then the database file and its `-wal` read as bytes while the store's connection is still open, so a close-time checkpoint cannot hide a copy. Beside it: `a_row_moved_to_another_pane_does_not_open`, `a_key_that_cannot_be_read_keeps_the_rows_and_saves_nothing_this_run` (not found with rows, and a refused read), `two_first_saves_mint_one_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`.
specs/055-restore-after-restart/plan.md:163:`SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true: one item in the login keychain; it protects the restore copy in a copy of the database whose holder does not also have the key (a backup or a migration can carry the keychain too); under Q1 (a) another process reading it gets a dialog, under (b) it would not; a changed build can ask at its first read, and Allow Once can ask again at a later launch; iCloud Keychain does not sync it; a key read at the start of a run stays usable for that run; Blocks, the layout and row metadata are readable; and output saved before the seal was deleted as rows, its bytes possibly still in the file's free space (§5).
specs/055-restore-after-restart/plan.md:190:Store API: `save_sealed_scrollback(pane_key, program, cwd, nonce, sealed)`; `load_sealed_scrollback(pane_key, program) -> Option<SealedRow { saved_at, nonce, sealed }>`, which keeps today's program filter; `any_sealed_scrollback() -> bool` for §4.2; `retain_sealed_scrollback(keep)` and `prune_sealed_scrollback(days)`, with the placeholder discipline of `:2323-2354`. The plaintext `save_scrollback` and `load_scrollback` are removed, and so are the old table's retain and prune, since the open-time delete empties it; the startup prune (`state.rs:1202-1206`) prunes the sealed table. Round 1 found no other reader of `pane_scrollback`.
specs/055-restore-after-restart/plan.md:192:What is claimed about the plaintext an earlier build saved: its rows are deleted the first time this build opens the file, and no build can add one afterwards. Not claimed: that its bytes are gone. A page SQLite freed before the upgrade, a page this delete frees, and a WAL frame holding either stay until SQLite reuses the space; `VACUUM` run on the file while Tervin is closed removes them. A pane whose row was deleted says only that it is a new shell (US1 AS4), and Settings' restore row says that output saved before the seal was deleted.
specs/055-restore-after-restart/plan.md:194:Tests, in the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` move to the sealed API; the UTF-8 tail-trim assertion moves to the host with the trim. New, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, and `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`.
specs/055-restore-after-restart/plan.md:198:`SavedPane` gains `outputKey?: string`: the key the pane's saved output is under. `buildSnapshot` writes `pane.restoreKey ?? id`; `parseSnapshot` keeps it only as a nonempty string and otherwise the pane's own id stands; `planRestore` sets `restoreKey` from `saved.outputKey ?? saved.id` (`session.ts:506`), so a restored pane inherits it; `saveSession` saves each pane under it and retains the snapshot's output keys (`store.ts:5472-5496`). If two panes would carry the same key, the first keeps it and the second uses its own id. `layouts.ts` classifies `outputKey` as `dropped` in `COMMITTED_PANE_FIELDS` (`:346`), so a committed layout never points at somebody's saved output. `SESSION_VERSION` does not move, for `backendId`'s reason.
specs/055-restore-after-restart/plan.md:255:With restore off nothing is resumed, and the records stay; a Thread still qualifying at a later launch with restore on is resumed then.
specs/055-restore-after-restart/tasks.md:46:- [ ] T011 [US3] [BLOCKED: Keychain review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-keychain-round2.txt`; the coordinating session runs it] `crates/tervin-app/src/scrollback_seal.rs` (plan.md §4.1 to §4.3): one `Mutex<SealState>` per run (Unknown, Ready, Unavailable) shared by loads and saves; one item, service `dev.tervin.app.scrollback`, account `restore-key`, in the login keychain named by `kSecUseKeychain` on the add and `kSecMatchSearchList` on the read; a mint only when not found and `any_sealed_scrollback()` is false, by `SecItemAdd`, with `errSecDuplicateItem` read once more; every other outcome Unavailable for the run, with `SecCopyErrorMessageString`'s words, and nothing deleted; AES-256-GCM through `ring` with plan.md §4.3's associated data; the raw key buffer cleared with `zeroize`; the UTF-8 tail trim moved here from the store; `save_scrollback` (`commands.rs:8112-8136`) seals after its password-prompt refusal. `objc2-security` (features `SecBase`, `SecItem`, `SecKeychain`), `ring` and `zeroize` made direct dependencies and `cargo deny check` run; the module named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). Tests first, against a throwaway file keychain made with `/usr/bin/security create-keychain` and opened with `SecKeychain::open`: `the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext` (a marker handed to `save_scrollback`, no command run, loaded back, then the file and its `-wal` read as bytes with the connection open), `a_row_moved_to_another_pane_does_not_open`, `a_row_saved_for_one_program_does_not_open_for_another_whose_bytes_concatenate_the_same`, `a_key_that_is_not_found_while_rows_exist_keeps_them_and_saves_nothing_this_run`, `a_refused_key_keeps_the_rows_and_saves_nothing_this_run`, `two_first_saves_mint_one_key`, `a_second_process_minting_at_once_reads_the_first_ones_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`, and the tail trim's UTF-8 assertion moved from `block-engine`.
specs/055-restore-after-restart/tasks.md:47:- [ ] T012 [US3] [BLOCKED: schema review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round2.txt`; the coordinating session runs it] plan.md §5: in `Store::migrate`'s batch, `pane_scrollback_sealed`, its `saved_at` index and the trigger `pane_scrollback_retired`; after the batch, in the same transaction, `DELETE FROM pane_scrollback` on every open; `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The sealed store API (`save_sealed_scrollback`, `load_sealed_scrollback` with the program filter, `any_sealed_scrollback`, `retain_sealed_scrollback`, `prune_sealed_scrollback`); the plaintext save, load, retain and prune removed; `state.rs:1202-1206` prunes the sealed table. In the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` moved to the sealed API. Tests first, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`; `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` still passes unchanged.
specs/055-restore-after-restart/tasks.md:48:- [ ] T013 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] In T011's commit (plan.md §4.6): `SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true, scoped to the restore copy, including that output saved before the seal was deleted as rows and its bytes can remain until reused or `VACUUM`.
specs/055-restore-after-restart/tasks.md:49:- [ ] T020 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] The output key (plan.md §6, FR-013): `SavedPane.outputKey`, written by `buildSnapshot` as `restoreKey ?? id`, read by `parseSnapshot` as a nonempty string, inherited by `planRestore`, saved under and retained by `saveSession`; a key two panes would share kept by the first; `outputKey` classified `dropped` in `COMMITTED_PANE_FIELDS`. Tests first: `a_restored_pane_saves_under_the_key_its_output_came_from` and `a_key_two_panes_would_share_is_kept_by_the_first` in `ui/src/lib/session.test.ts`; `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `ui/src/components/terminal-restore-copy.dom.test.tsx`; `outputKey` added to the fixtures of `every_saved_pane_field_is_classified_for_a_committed_file` and `every_forbidden_field_is_named_even_when_its_value_would_not_parse` in `ui/src/lib/layouts.test.ts`. Window only, and it may land before T011: until the seal, it only changes which key a plaintext row is saved under.
specs/055-restore-after-restart/tasks.md:50:- [ ] T021 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] Settings' restore row (`ui/src/surfaces/settings/appearance.tsx`): while the key is unavailable this run, the refusal sentence from `scrollback_save` or `scrollback_load`; with restore off, the sentence that the key stays in the login keychain and how to delete it; the sentence about output saved before the seal; and which Threads are resumed (plan.md §7.4). Dom tests in `ui/src/surfaces/settings/settings.scrollback.dom.test.tsx`, each sentence asserted word for word.
specs/055-restore-after-restart/tasks.md:86:- [ ] T035 DEFERRED: erasing the bytes of output an earlier build saved in plaintext (a retryable `VACUUM`, `secure_delete`, a verified WAL truncation and a cleanup-pending flag) and telling each pane its earlier output was deleted. Round 1 schema findings S1, S2 and S4. Settings and SECURITY.md say the rows were deleted and the bytes can remain until reused or `VACUUM`.
specs/055-restore-after-restart/tasks.md:87:- [ ] T036 DEFERRED: recovering by itself from a key that is not found (deleting the rows and minting a new key), and deleting the key item when restore is switched off. Round 1 Keychain findings K1 and K4. The rows wait until the key can be read or the person switches restore off and on and relaunches; the key item stays, and Settings says how to delete it.
specs/055-restore-after-restart/spec.md:32:| Each pane's visible history, up to 2,000 lines (`serialisePane`, `ui/src/components/TerminalPane.tsx:2107`) and 256 KiB (`MAX_SCROLLBACK_BYTES`, `crates/block-engine/src/store.rs:2258`), trimmed from the front | `pane_scrollback`, `store.rs:474-489`; `save_scrollback` `:2265`, `load_scrollback` `:2303`; IPC `scrollback_save`, `scrollback_load`, `scrollback_retain`, `crates/tervin-app/src/commands.rs:8082-8173` |
specs/055-restore-after-restart/spec.md:77:4. **Given** restore switched off, **Then** the checkpoint writes nothing.
specs/055-restore-after-restart/spec.md:87:3. **Given** the key cannot be read, for any reason (the item is not found, the person pressed Deny, the keychain is locked and stays locked, its volume is unavailable), **Then** every row is kept, no key is made, no output is saved for the rest of this run, the layout is still saved with each pane naming the row it came from (FR-013), and each restored pane and Settings say why in macOS's words, once. Nothing is deleted and nothing is written in plaintext instead. The person discards rows that will never open by switching restore off and on and relaunching.
specs/055-restore-after-restart/spec.md:89:5. **Given** restore switched off, **Then** every sealed row is deleted, including one from a save that was already on its way, by the next save at the latest. The key item is not deleted; Settings says it stays in the login keychain, opens nothing, and can be deleted in Keychain Access.
specs/055-restore-after-restart/spec.md:90:6. **Given** a database an earlier build wrote plaintext output into, **When** this build opens it, **Then** those rows are deleted and no build, this one or an earlier one already running or started later, can write one again. The panes restore without that output and each says only that it is a new shell (US1 AS4); Settings' restore row says output saved before the seal was deleted, that its bytes can remain in the file's free space until reused, and that `VACUUM` on the file with Tervin closed removes them.
specs/055-restore-after-restart/spec.md:141:- A pane restored, never touched, and restored again keeps its row: its output key is inherited across any number of restarts (FR-013), where today `scrollbackRetain` holds one generation of restore keys (`store.ts:5482-5496`). The agent line of US6 is not carried into a second restart: the restored pane has no `threadId`.
specs/055-restore-after-restart/spec.md:147:- History retention prunes sealed rows by age as it prunes plaintext ones (`state.rs:1205`).
specs/055-restore-after-restart/spec.md:189:- **Output an earlier build saved in plaintext is deleted as rows, not erased.** Its bytes, and copies in the WAL, can stay in the file's free space until SQLite reuses it; `VACUUM` on the file with Tervin closed removes them. A pane whose earlier output was deleted this way does not say so; Settings does.
specs/055-restore-after-restart/spec.md:190:- **The key item outlives restore being switched off.** Tervin never deletes it; Keychain Access does.
specs/055-restore-after-restart/spec.md:191:- **A key that cannot be read is not recovered from automatically.** The rows wait, and no output is saved, until the key can be read or the person switches restore off and on and relaunches.

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "nl -ba crates/tervin-app/src/commands.rs | sed -n '11949,12070p'; nl -ba crates/block-engine/src/store.rs | sed -n '1154,1202p;5240,5320p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
 11949	/// and its sibling [`theme_import`] is.
 11950	#[tauri::command]
 11951	pub async fn theme_export(theme: String) -> Result<String> {
 11952	    blocking(move || write_theme_file(&themes_dir(), &theme).map(|p| p.display().to_string())).await
 11953	}
 11954	
 11955	/// Read back a theme file, so a theme can be moved between machines.
 11956	#[tauri::command]
 11957	pub async fn theme_import(path: String) -> Result<String> {
 11958	    blocking(move || read_theme_file(Path::new(&path))).await
 11959	}
 11960	
 11961	// ======================================================== universal search
 11962	//
 11963	// One query, every store Tervin keeps, each answer labelled by where it came from.
 11964	// This crate is where it can live at all: `Store`, `GitService` and `FileIndex` meet
 11965	// on `AppState` and nowhere below it, and giving a lower crate a second one of them
 11966	// would be exactly the dependency the layout exists to prevent.
 11967	//
 11968	// **The spec's ten sources are not ten indexes, and collapsing them is the honest
 11969	// reading rather than a shortcut.** `docs/v1/specs/17-universal-search.md` lists
 11970	// scrollback, Blocks, commands, output, errors, files, prompts, summaries, tasks,
 11971	// commits and sessions. Commands, output and errors are three *columns of one Block*:
 11972	// `blocks_fts` already indexes the command and the output together, and "errors" is
 11973	// `BlockSummary::error_count` on the row that comes back. Three fan-out arms over one
 11974	// index would return the same Block three times and call it three findings. They become
 11975	// content-type filters in 17.3, which is where a filter belongs.
 11976	//
 11977	// What is here: Blocks, agent prompts, project files, commits — the four the slice's
 11978	// exit criteria name. What is not: sessions, which say so rather than returning an
 11979	// empty list (see [`SearchSource::Sessions`]); live scrollback across panes, which is
 11980	// the rest of 17.2 and needs the panes themselves; and tasks, which need spec 16.
 11981	//
 11982	// Ranking *between* sources is deliberately absent. Hits come back source by source in
 11983	// the order of [`SearchResults::sources`], because a single merged order needs a score
 11984	// comparable across a FTS5 rank, a fuzzy path score and a commit date — which is 17.4's
 11985	// problem and not one to guess at here.
 11986	
 11987	/// Where one hit came from.
 11988	///
 11989	/// A closed set, and one member of it never produces a hit: see [`Self::Sessions`].
 11990	#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
 11991	#[serde(rename_all = "snake_case")]
 11992	pub enum SearchSource {
 11993	    /// Persisted Blocks: the command, its output, its tags, its note, and any
 11994	    /// annotation written on a range of it.
 11995	    Blocks,
 11996	    /// Prompts the user wrote and replies agents gave.
 11997	    Prompts,
 11998	    /// Paths in the project index.
 11999	    Files,
 12000	    /// Commits in the repository the project is in.
 12001	    Commits,
 12002	    /// Declared absent, and the reason travels with it.
 12003	    ///
 12004	    /// The history schema has no session record to search — `blocks`, `events`,
 12005	    /// `threads`, `audit`, `workspaces`, `pane_scrollback`, `saved_commands`,
 12006	    /// `recent_dirs`, `kv`, and nothing else — and `blocks.session_id` is a column
 12007	    /// with no table behind it. Reporting zero matches would be a claim about data
 12008	    /// Tervin does not keep, so this source is always `unavailable` with the sentence
 12009	    /// that says why.
 12010	    Sessions,
 12011	}
 12012	
 12013	/// What one source had to say, present whether or not it found anything.
 12014	///
 12015	/// The reason this is not just a count: an empty list and a source that could not be
 12016	/// asked are different facts, and a search that renders them the same way tells the
 12017	/// user "nothing matched" about a store it never read.
 12018	#[derive(Debug, Clone, Serialize)]
 12019	pub struct SourceReport {
 12020	    pub source: SearchSource,
 12021	    /// How many of [`SearchResults::hits`] this source contributed.
 12022	    pub matches: usize,
 12023	    /// Why this source answered nothing at all. `None` means it answered.
 12024	    pub unavailable: Option<String>,
 12025	    /// What a `matches: 0` from this source does not rule out.
 12026	    ///
 12027	    /// Set only where the search was bounded *before* matching began, which is a
 12028	    /// different thing from a result limit. FTS5 and the fuzzy matcher both consider
 12029	    /// every row and hand back the best `limit` of them; `git log` and the project
 12030	    /// index walk stop early, so a miss there is not evidence of absence.
 12031	    pub partial: Option<String>,
 12032	}
 12033	
 12034	/// One thing a search found, tagged by what kind of thing it is.
 12035	///
 12036	/// Each variant carries the type that surface already draws, rather than a flattened
 12037	/// row of its own: a Block hit is a `BlockSummary` because that is what History renders
 12038	/// and what `blockOutput` acts on, and re-describing it here would be a second shape to
 12039	/// keep in step with the first.
 12040	#[derive(Debug, Clone, Serialize)]
 12041	#[serde(tag = "kind", rename_all = "snake_case")]
 12042	pub enum SearchHit {
 12043	    /// Boxed because a `BlockSummary` is more than twice the size of any other hit, and
 12044	    /// an unboxed variant sets the footprint of every element in `hits` — a thousand
 12045	    /// file matches would each carry room for a Block they are not. Serde looks straight
 12046	    /// through the box, so the wire shape is the same one History already receives.
 12047	    Block {
 12048	        block: Box<BlockSummary>,
 12049	    },
 12050	    Prompt {
 12051	        prompt: block_engine::PromptHit,
 12052	    },
 12053	    File {
 12054	        file: file_index::Completion,
 12055	    },
 12056	    Commit {
 12057	        commit: git_service::Commit,
 12058	    },
 12059	}
 12060	
 12061	/// The eight narrowings the spec asks for, in one object.
 12062	///
 12063	/// **No source answers all eight, and that is the design rather than a shortfall.** A
 12064	/// path in the project index has no branch and no exit status; an event has a runtime, a
 12065	/// project and a time and nothing else; a commit has a date and an author. So the rule
 12066	/// this whole module turns on is: a source asked a question it cannot answer is reported
 12067	/// as *not searched*, with the sentence naming which filter it could not answer — never
 12068	/// searched-and-ignored, which would put rows under a filter that did not apply to them,
 12069	/// and never silently dropped, which would make the answer look complete.
 12070	///
  1154	    pub fn all_agents(&self) -> Result<Vec<String>> {
  1155	        let conn = self.conn.lock();
  1156	        let mut stmt = conn.prepare(
  1157	            "SELECT runtime_id FROM events WHERE runtime_id != '' \
  1158	             GROUP BY runtime_id ORDER BY MAX(ts) DESC",
  1159	        )?;
  1160	        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
  1161	        Ok(rows.collect::<rusqlite::Result<Vec<String>>>()?)
  1162	    }
  1163	
  1164	    // ----------------------------------------------------------- annotations
  1165	
  1166	    /// Attach a note to a range of lines in a Block's output.
  1167	    ///
  1168	    /// **Only a Block's output can carry one, and that is a decision rather than an
  1169	    /// omission.** What a line number needs, to still mean the same region tomorrow, is
  1170	    /// text that is never rewritten — which is exactly what `output_inline` and
  1171	    /// `output_spill` are: written once when the command ends, read back byte for byte
  1172	    /// afterwards. Live scrollback has nothing of the kind. `pane_scrollback` holds one
  1173	    /// serialised blob per run under a `pane_key` that is minted per process, and reflow
  1174	    /// re-wraps every row the moment the window changes width, so "line 12 of that pane"
  1175	    /// would point at different text after the next restore and would say nothing about
  1176	    /// it. An anchor that drifts silently is worse than a refusal that is written down,
  1177	    /// so this takes a [`BlockId`] and there is no pane-scoped counterpart.
  1178	    ///
  1179	    /// The range is not checked against the output's length. Doing that would mean
  1180	    /// reading the whole spill file — up to [`crate::model::DEFAULT_MAX_SPILL`] — and
  1181	    /// stripping it a second time to count lines the same way `block_output` does, and
  1182	    /// the two counts drifting apart is a worse failure than the one it would catch. The
  1183	    /// interface only offers lines that exist, and an annotation whose range runs past
  1184	    /// the end is still listed with its numbers rather than hidden.
  1185	    pub fn add_annotation(
  1186	        &self,
  1187	        block_id: &BlockId,
  1188	        first_line: u32,
  1189	        last_line: u32,
  1190	        text: &str,
  1191	    ) -> Result<Annotation> {
  1192	        let text = text.trim();
  1193	        if text.is_empty() {
  1194	            return Err(StoreError::Invalid(
  1195	                "An annotation needs something written on it.".to_string(),
  1196	            ));
  1197	        }
  1198	        if text.len() > MAX_ANNOTATION {
  1199	            return Err(StoreError::Invalid(format!(
  1200	                "That annotation is {} bytes and the limit is {}.",
  1201	                text.len(),
  1202	                MAX_ANNOTATION
  5240	            id         TEXT PRIMARY KEY,
  5241	            updated_at TEXT NOT NULL,
  5242	            state      TEXT NOT NULL,
  5243	            json       TEXT NOT NULL
  5244	        );
  5245	    "#;
  5246	
  5247	    /// A Block on disk, so an upgrade can be checked against data rather than against
  5248	    /// an empty file.
  5249	    fn stored_block(store: &Store, command: &str) -> BlockId {
  5250	        let mut block = Block::new(PaneId::new(), SessionId::new(), command, "/proj", "local");
  5251	        block.output.inline = b"the output this Block must still have afterwards\n".to_vec();
  5252	        block.output.total_bytes = block.output.inline.len() as u64;
  5253	        store.upsert_block(&block).unwrap();
  5254	        block.id
  5255	    }
  5256	
  5257	    /// `PRAGMA user_version`, read from outside the `Store` that wrote it.
  5258	    fn stamped_version(path: &Path) -> i64 {
  5259	        Connection::open(path)
  5260	            .unwrap()
  5261	            .pragma_query_value(None, "user_version", |row| row.get(0))
  5262	            .unwrap()
  5263	    }
  5264	
  5265	    /// Write a `user_version` directly, standing in for a build that is not this one.
  5266	    fn stamp(path: &Path, version: i64) {
  5267	        Connection::open(path)
  5268	            .unwrap()
  5269	            .pragma_update(None, "user_version", version)
  5270	            .unwrap();
  5271	    }
  5272	
  5273	    /// The schema as a shape that can be compared: every object by name, and every
  5274	    /// table by its columns.
  5275	    ///
  5276	    /// Names and columns rather than the `sql` text in `sqlite_master`, because
  5277	    /// `ALTER TABLE ADD COLUMN` appends to the stored `CREATE` rather than rewriting
  5278	    /// it, so an adopted database's text differs from a fresh one's by whitespace and
  5279	    /// comments while describing the same table. What a read or a write actually
  5280	    /// depends on is which columns exist, which is what this compares.
  5281	    fn shape(path: &Path) -> BTreeMap<String, Vec<String>> {
  5282	        let conn = Connection::open(path).unwrap();
  5283	        let mut objects = conn
  5284	            .prepare("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
  5285	            .unwrap()
  5286	            .query_map([], |row| {
  5287	                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
  5288	            })
  5289	            .unwrap()
  5290	            .collect::<rusqlite::Result<Vec<_>>>()
  5291	            .unwrap();
  5292	        objects.sort();
  5293	
  5294	        let mut out = BTreeMap::new();
  5295	        for (kind, name) in objects {
  5296	            // Bound rather than interpolated: SQLite takes a parameter for a
  5297	            // table-valued function's argument, and nothing here needs the argument to
  5298	            // become part of the statement.
  5299	            let columns = conn
  5300	                .prepare("SELECT name FROM pragma_table_info(?1) ORDER BY cid")
  5301	                .unwrap()
  5302	                .query_map(params![&name], |row| row.get::<_, String>(0))
  5303	                .unwrap()
  5304	                .collect::<rusqlite::Result<Vec<_>>>()
  5305	                .unwrap();
  5306	            out.insert(format!("{kind} {name}"), columns);
  5307	        }
  5308	        out
  5309	    }
  5310	
  5311	    #[test]
  5312	    fn a_fresh_database_records_the_current_schema_version() {
  5313	        let dir = tempfile::tempdir().unwrap();
  5314	        let path = dir.path().join("workspace.db");
  5315	        drop(Store::open(&path).unwrap());
  5316	
  5317	        // Without this the next build has nothing to compare against, and the whole
  5318	        // scheme is a pragma nobody ever writes.
  5319	        assert_eq!(stamped_version(&path), SCHEMA_VERSION);
  5320	    }

hook: PostToolUse
exec
/bin/zsh -lc "nl -ba ui/src/surfaces/settings/appearance.tsx | sed -n '522,561p'; nl -ba ui/src/App.tsx | sed -n '935,987p'; rg -n 'setAppearance:|clearSavedSession|forgetSavedSession|session\\.restore' ui/src/lib/store.ts" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
   522	      {/* What this promises depends on who owns the pseudo-terminals, which is why the
   523	          sentence is chosen rather than written here. A window that owns its own loses
   524	          them on exit; a window whose panes are in a daemon can ask for them back. The
   525	          second wording is only reachable because a daemon answered a handshake, a
   526	          capability upgraded by evidence, never by configuration, and it still refuses
   527	          to say how the restore will go, because that is settled pane by pane at the
   528	          next launch. See `restoreClaim`. */}
   529	      <Group
   530	        label={t("settings.label.reopenLastSession")}
   531	        // Chained through `supervisor` as well as `environment`: this reads a value that
   532	        // crossed IPC, and the weaker claim is the right answer to a shape that did not
   533	        // carry one, the same reason `null` means the window's wording below.
   534	        hint={restoreClaim(s.environment?.supervisor?.kind ?? null)}
   535	      >
   536	        <SwitchRow
   537	          on={a.restoreSession}
   538	          onChange={(restoreSession) => {
   539	            s.setAppearance({ restoreSession });
   540	            // Said now rather than discovered later: switching this off deletes what was
   541	            // saved, and that is not something to find out afterwards.
   542	            if (!restoreSession) {
   543	              s.pushNotice(
   544	                t("settings.notice.sessionDeleted"),
   545	              );
   546	            }
   547	          }}
   548	          label={a.restoreSession ? "Reopening the last session" : "Starting with one empty pane"}
   549	        />
   550	      </Group>
   551	
   552	      <Group
   553	        label={t("settings.label.pasteHistory")}
   554	        // Four sentences down to two, and both of the two are claims rather than
   555	        // explanation: where this is kept and when it goes, and the boundary, which is that Tervin
   556	        // cannot read the system clipboard's history, so a row that only said "paste
   557	        // history" would be claiming a reach it has not got. What went is why anyone
   558	        // would switch it off, which is that the list holds whatever was on the
   559	        // clipboard and that routinely includes a password or a token. That is the
   560	        // argument for emptying it on the spot rather than at the next launch, and the
   561	        // sentence that survives is the behaviour it argued for.
   935	        t.titlePinned,
   936	        t.root && serialisePaneTree(t.root),
   937	        t.activePaneId,
   938	      ]),
   939	      Object.values(st.panes).map((p) => [p.id, p.cwd, p.program]),
   940	    ]),
   941	  );
   942	  const restoreEnabled = useWorkspace((st) => st.appearance.restoreSession);
   943	
   944	  useEffect(() => {
   945	    const handle = setTimeout(() => {
   946	      void useWorkspace.getState().saveSession(serialisePane);
   947	    }, 1200);
   948	    return () => clearTimeout(handle);
   949	  }, [layoutKey, restoreEnabled]);
   950	
   951	  // The output itself, saved while it flows (spec 055, US2). A layout save and a close are
   952	  // the only other writers, and a kernel panic or a power cut delivers neither, so without
   953	  // this a restart brings back the screen from the last split or `cd`. Only the panes that
   954	  // wrote something since the last checkpoint are saved; see `checkpointSerialiser`.
   955	  useEffect(() => {
   956	    if (!restoreEnabled) return;
   957	    const handle = setInterval(() => {
   958	      const serialise = checkpointSerialiser();
   959	      if (serialise) void useWorkspace.getState().saveSession(serialise);
   960	    }, CHECKPOINT_MS);
   961	    return () => clearInterval(handle);
   962	  }, [restoreEnabled]);
   963	
   964	  useEffect(() => {
   965	    // The debounce above can still be pending when the window goes away, so the last
   966	    // change is flushed here too. `pagehide` fires for a closing window where
   967	    // `beforeunload` is unreliable inside a webview.
   968	    //
   969	    // Three listeners rather than two, and the third is not redundant: on macOS the
   970	    // close button hides the window instead of destroying it, which fires neither of the
   971	    // other two. Without `window://hidden` the one gesture people use to put an
   972	    // application away would be the one that stopped saving their layout — a regression
   973	    // with no error and no symptom until the next launch came back wrong.
   974	    const flush = () => void useWorkspace.getState().saveSession(serialisePane);
   975	    window.addEventListener("pagehide", flush);
   976	    window.addEventListener("beforeunload", flush);
   977	    const hidden = api.on<void>(api.WINDOW_HIDDEN_EVENT, flush);
   978	    return () => {
   979	      window.removeEventListener("pagehide", flush);
   980	      window.removeEventListener("beforeunload", flush);
   981	      void hidden.then((release) => release());
   982	    };
   983	  }, []);
   984	
   985	  /**
   986	   * Re-read the repository when the window comes back.
   987	   *
3597:  setAppearance: (patch: Partial<Appearance>) => void;
6655:  setAppearance: (patch) => {

hook: PostToolUse
exec
/bin/zsh -lc "nl -ba specs/055-restore-after-restart/spec.md | sed -n '46,70p;132,148p'; nl -ba specs/055-restore-after-restart/plan.md | sed -n '196,223p'; git --no-optional-locks status --short" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
    46	- **G4. Restored output looks live.** It is written in its original colours; only the line under it is dim (`paneNote`, `TerminalPane.tsx:2165-2167`). The line names no time and does not say that the prompt below it is a new shell.
    47	- **G5. No Thread can be continued.** `ThreadStartRequest.resume_id` exists (`ui/src/lib/api.ts:2676`) and no window code sets it (`ui/src/screens.tsx:573` writes `null`). It would not continue a Thread anyway: `start_thread_agent` mints a new `ThreadId` and places a new worktree for it (`commands.rs:5140-5170`), so a resume through `thread_start` is a second Thread in a second checkout, which Codex treats as a fork (`app_server.rs:702`). A Thread row also records no profile id (`thread.rs:146-174`), so nothing says which profile to resume it with.
    48	- **G6. Being opened at all.** After a restart Tervin runs again only if macOS reopens it ("Reopen windows when logging back in") or the person does. Tervin registers no login item.
    49	
    50	**What cmux does**, from spec 051's research (cmux 0.65.2, `specs/051-pane-layouts/research.md:178`): layout, directories, scrollback "best effort" and browser state are restored; live processes are not; "a resume command runs automatically only when trusted"; secret-looking environment keys are dropped. That last row is how an agent in a cmux pane comes back, and it is Q2 here.
    51	
    52	## User Scenarios & Testing
    53	
    54	### User Story 1 - The arrangement comes back after a restart, every pane a new shell that says so (Priority: P1) MVP
    55	
    56	**Why this priority**: it is the request. Most of it is built; what is missing is G2, and a pane that says what it is.
    57	
    58	**Independent Test**: `ui/src/lib/session.test.ts` (pure); `ui/src/components/terminal-restore-copy.dom.test.tsx` (a real xterm, the PTY boundary stubbed as that file already stubs it); `tests/e2e/persistence.e2e.ts` in the real window with a real shell.
    59	
    60	**Acceptance Scenarios**:
    61	
    62	1. **Given** a tab of three panes in which Claude Code was seen in one, **When** Tervin is relaunched with no daemon, **Then** all three panes come back in their directories, with their saved output, each with a new shell.
    63	2. **Given** the same with a daemon still holding the three sessions, **Then** all three are asked for back, and the one Claude Code is still running in comes back live with "reattached" under the daemon's replay, as any other pane does.
    64	3. **Given** a pane that got a new shell, **Then** under its restored output it says "restored from your last session; nothing above is running", unchanged, and below that "a new shell, started HH:MM after Tervin restarted", with the local time the shell was started. A pane restored with a program (an SSH pane) says it started that program again instead of a shell.
    65	4. **Given** a pane with no saved output, **Then** it still says it is a new shell, with the time, and says nothing about output above it.
    66	5. **Given** a command that was running before the restart, **Then** it is not run again, and no Block is made from the restored output; Blocks recorded before the restart keep the status they had.
    67	
    68	### User Story 2 - Output written up to shortly before an unclean restart is kept (Priority: P1)
    69	
    70	**Independent Test**: `ui/src/components/terminal-restore-copy.dom.test.tsx` or a sibling dom test with a real xterm; the real window cannot be power-cycled by a test, which tasks.md says.
   132	
   133	**Independent Test**: the existing `terminal-restore-copy.dom.test.tsx` mixed-restore claims, `tests/e2e/reattach.e2e.ts`, `crates/tervin-app/tests/supervisor_choice.rs`.
   134	
   135	**Acceptance Scenarios**:
   136	
   137	1. **Given** a mixed restore, **Then** each pane is decided on its own supervisor's answer, exactly as today, and only a pane that got a new shell draws US1's and US4's lines.
   138	
   139	### Edge Cases
   140	
   141	- A pane restored, never touched, and restored again keeps its row: its output key is inherited across any number of restarts (FR-013), where today `scrollbackRetain` holds one generation of restore keys (`store.ts:5482-5496`). The agent line of US6 is not carried into a second restart: the restored pane has no `threadId`.
   142	- A row whose program differs from the pane's is not restored (`load_scrollback`, `store.rs:2303-2316`), sealed or not.
   143	- A restored row trimmed from the front can start inside an escape sequence; the faint rewrite must not turn a fragment into a different sequence.
   144	- A private-mode CSI ending in `m` (`ESC[>4;2m`, XTMODKEYS) is not SGR and is left alone.
   145	- The quick terminal's pane is not in a snapshot today and is not here.
   146	- A tmux control-mode pane is still left out (`session.ts:249`), for the reason its comment gives.
   147	- History retention prunes sealed rows by age as it prunes plaintext ones (`state.rs:1205`).
   148	
   196	### 6. The output key (K2; window; with the Keychain review, round 2)
   197	
   198	`SavedPane` gains `outputKey?: string`: the key the pane's saved output is under. `buildSnapshot` writes `pane.restoreKey ?? id`; `parseSnapshot` keeps it only as a nonempty string and otherwise the pane's own id stands; `planRestore` sets `restoreKey` from `saved.outputKey ?? saved.id` (`session.ts:506`), so a restored pane inherits it; `saveSession` saves each pane under it and retains the snapshot's output keys (`store.ts:5472-5496`). If two panes would carry the same key, the first keeps it and the second uses its own id. `layouts.ts` classifies `outputKey` as `dropped` in `COMMITTED_PANE_FIELDS` (`:346`), so a committed layout never points at somebody's saved output. `SESSION_VERSION` does not move, for `backendId`'s reason.
   199	
   200	What follows: a pane keeps one row across any number of restarts. A run in which the key is unavailable saves no output and still writes a layout whose panes name the rows they came from, so the next launch that can read the key restores them. A pane held at a password prompt across a restart keeps its older row too, which today it loses.
   201	
   202	Tests: `a_restored_pane_saves_under_the_key_its_output_came_from` in `session.test.ts`, and `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `terminal-restore-copy.dom.test.tsx`, where `scrollback_save` refuses and a second restore from the snapshot just written asks for the original key.
   203	
   204	### 7. The resume (FR-009, FR-010; blocked on the IPC review, round 2)
   205	
   206	#### 7.1 What a launch records
   207	
   208	`Thread` (`crates/tervin-core/src/thread.rs:146-174`) gains `launch: Option<LaunchRecord>`, serde default `None`:
   209	
   210	```rust
   211	pub struct LaunchRecord {
   212	    pub profile_id: String,
   213	    pub profile_digest: String,   // SHA-256 (sha2) of the profile as loaded, serde_json
   214	    pub model: Option<String>,    // what LaunchConfig carried
   215	    pub effort: Option<String>,
   216	    pub cwd_canonical: String,    // canonicalize(placement.cwd()) at registration
   217	}
   218	```
   219	
   220	`register_launched_thread` (`commands.rs:5258-`) writes it only when called from `launch_thread` and the profile's runtime is `claude-code`; the Board's call (`work.rs:5181`) writes none. `StartedThread` carries the resolved model, effort and permission mode from `thread_launch_config` so registration can record them. Registration also writes the resolved permission mode (the request's, else the profile's, else `default`) into the row's existing `permission_mode`, which today stays at `Thread::new`'s value.
   221	
   222	The digest covers what the profile holds, which is what the profiles file already stores in plaintext: binary, arguments, environment values typed into the profile, the names (not values) of secrets read from the environment, endpoint, model and mode. A secret's value changing in the environment is not detected and does not need to be: it is the same account's credential.
   223	
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-bR38S18o' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-uPaDsYnb' (errno=Operation not permitted)

hook: PostToolUse
exec
/bin/zsh -lc "rg --files --hidden /Users/quintinbotes/.cargo/registry/src | rg '(libsqlite3-sys-0\\.38\\.2/sqlite3/sqlite3.c|rusqlite-0\\.40\\.2/src/(transaction|lib|pragma)\\.rs)"'$'"'" in /Users/quintinbotes/Projects/tervin-restore
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
 succeeded in 178ms:
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/pragma.rs
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/lib.rs
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c

hook: PostToolUse
hook: PostToolUse Completed
codex
The planned trigger covers the legacy writer in the source. I’m checking two separate promises now: what switch-off guarantees when a save fails, and what `VACUUM` guarantees while another SQLite reader holds the WAL open.
hook: PreToolUse
hook: PreToolUse Completed
web search: 
web search: https://www.sqlite.org/lang_createtrigger.html
hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "rg -n 'OP_Transaction:|case OP_Transaction|sqlite3_step\\(|sqlite3RunVacuum\\(|sqlite3BtreeCopyFile\\(|sqlite3PagerCloseWal\\(|sqlite3WalClose\\(|SQLITE_BUSY_SNAPSHOT|#define SQLITE_VERSION ' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c | tail -65" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
228176:    while( p->rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pXInfo) ){
228316:    sqlite3_step(p->objiter.pTmpInsert);
228340:    if( rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pStmt) ){
228811:  while( rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pStmt) ){
228925:       && sqlite3_step(pCnt)==SQLITE_ROW
229532:    sqlite3_step(pWriter);
229597:          sqlite3_step(pUpdate);
229623:      /* Coverage: it may be that this sqlite3_step() cannot fail. There
229628:      if( SQLITE_ROW==sqlite3_step(pStmt) ){
229680:      sqlite3_step(pInsert);
229711:    if( p->rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pPragma) ){
229739:  while( p->rc==SQLITE_OK && sqlite3_step(pSql)==SQLITE_ROW ){
229758:  while( p->rc==SQLITE_OK && sqlite3_step(pSql)==SQLITE_ROW ){
229763:    sqlite3_step(pInsert);
229807:              int rc = sqlite3_step(pIter->pSelect);
230026:    if( SQLITE_ROW==sqlite3_step(pStmt) ){
230074:      if( SQLITE_ROW==sqlite3_step(pStmt) ){
230086:        if( SQLITE_ROW==sqlite3_step(pStmt) ){
232119:    rc = sqlite3_step(pCsr->pStmt);
234637:  while( SQLITE_ROW==sqlite3_step(pStmt) ){
234681:    while( SQLITE_ROW==sqlite3_step(pStmt) ){
235077:  if( rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pStmt) ){
235664:      while( SQLITE_ROW==sqlite3_step(pStmt) ){
235727:        while( SQLITE_ROW==sqlite3_step(pStmt) ){
236656:          if( sqlite3_step(pSel)==SQLITE_ROW ){
238315:    rc = sqlite3_step(pSelect);
238549:    sqlite3_step(p->pDelete);
238583:    sqlite3_step(pUp);
238619:      sqlite3_step(p->pInsert);
238682:        sqlite3_step(pApply->pDelete);
238793:    sqlite3_step(pList);
238893:  if( rc==SQLITE_OK && sqlite3_step(pSelect)==SQLITE_ROW ){
238916:    sqlite3_step(pApply->pDelete);
239032:      sqlite3_step(pInsert);
239798:      if( rc==SQLITE_OK && SQLITE_ROW!=sqlite3_step(pTab->pDfltStmt) ){
246655:    while( SQLITE_ROW==sqlite3_step(p) ){
251559:  sqlite3_step(p->pWriter);
251583:  sqlite3_step(p->pDeleter);
251610:    sqlite3_step(p->pIdxDeleter);
251900:    if( SQLITE_ROW==sqlite3_step(p->pDataVersion) ){
253302:  if( SQLITE_ROW==sqlite3_step(pIdxSelect) ){
253395:    if( sqlite3_step(pSel)==SQLITE_ROW ){
254749:          assert_nc( sqlite3_step(pIdxSelect)!=SQLITE_ROW );
254879:    sqlite3_step(p->pIdxWriter);
255712:      sqlite3_step(p->pDeleteFromIdx);
256151:      sqlite3_step(pStmt);
259079:  while( p->rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pStmt) ){
261037:  rc = sqlite3_step(pSorter->pStmt);
261174:        rc = sqlite3_step(pCsr->pStmt);
261361:        if( SQLITE_ROW==sqlite3_step(pStmt) ){
261870:    rc = sqlite3_step(pCsr->pStmt);
264529:    if( sqlite3_step(pSeek)!=SQLITE_ROW ){
264574:      if( sqlite3_step(pSeek)!=SQLITE_ROW ){
264686:    if( SQLITE_ROW==sqlite3_step(pLookup) ){
264726:      sqlite3_step(pReplace);
264819:      sqlite3_step(pDel);
264833:      sqlite3_step(pDel);
264898:  while( rc==SQLITE_OK && SQLITE_ROW==sqlite3_step(pScan) ){
264986:      sqlite3_step(pReplace);
265068:      sqlite3_step(pInsert);
265161:      if( SQLITE_ROW==sqlite3_step(pCnt) ){
265284:      while( SQLITE_ROW==sqlite3_step(pScan) ){
265472:    if( SQLITE_ROW==sqlite3_step(pLookup) ){
265561:    sqlite3_step(pReplace);
268557:  if( pStmt && sqlite3_step(pStmt)==SQLITE_ROW ){

exec
/bin/zsh -lc "python3 -c 'import sqlite3; print(sqlite3.sqlite_version); print(hasattr(sqlite3.Connection, \"deserialize\"))'; sqlite3 -version" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-T9QwVfz0' (errno=Operation not permitted)
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-Qk5xXwGe' (errno=Operation not permitted)
3.54.0
False
3.54.0 2026-04-09 12:25:13 8fa8248e303219400c646a885e36dfc52eae33d83f4412e3f369b2be5373aapl (64-bit)

hook: PostToolUse
exec
/bin/zsh -lc "nl -ba ui/src/lib/store.ts | sed -n '6650,6687p'; rg -n 'saveAppearance|appearance_(save|set)|fn blocking' ui/src/lib/store.ts crates/tervin-app/src/commands.rs; nl -ba crates/block-engine/src/store.rs | sed -n '5080,5099p;157,186p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
  6650	      return { panes: { ...s.panes, [paneId]: { ...pane, name: named } } };
  6651	    }),
  6652	
  6653	  // ------------------------------------------------------------- appearance
  6654	
  6655	  setAppearance: (patch) => {
  6656	    const appearance = { ...get().appearance, ...patch };
  6657	    set({ appearance });
  6658	    // Emptied here rather than in the control that switched it off, so every route to
  6659	    // that decision — Settings today, a restored record or a future control tomorrow —
  6660	    // arrives at the same erase. The list holds whatever was on the clipboard, which
  6661	    // routinely includes a credential; a switch that stopped *adding* to it and left what
  6662	    // was already there until quit would be a control that does not do what it says.
  6663	    if (patch.pasteHistory === false) clearPasteHistory();
  6664	    // Persisted best-effort: a settings write must never block the UI, and a
  6665	    // failure to save a font size is not worth an error dialog.
  6666	    void api.settingsSet(APPEARANCE_KEY, JSON.stringify(appearance)).catch(() => {});
  6667	    // The theme in force, which under "system" is the observed one rather than a stored
  6668	    // choice: a program's DEC 2031 query is answered with what the person can see.
  6669	    reportColorScheme(appearance, get().systemAppearance);
  6670	  },
  6671	
  6672	  observeSystemAppearance: (system) => {
  6673	    const { appearance, systemAppearance } = get();
  6674	    const before = themeIsDark(appearance.theme, systemAppearance);
  6675	    set({ systemAppearance: system });
  6676	
  6677	    const after = themeIsDark(appearance.theme, system);
  6678	    // Nothing is persisted and nothing is reported when the theme did not move. The OS
  6679	    // is observed at startup and on every appearance notification, and most of those
  6680	    // say what the last one said; a report per observation would be a settings write
  6681	    // and a redraw in every subscribed program for no change at all.
  6682	    if (after !== before) reportColorScheme(appearance, system);
  6683	  },
  6684	
  6685	  saveCustomPalette: (palette) => {
  6686	    // Appended after the others with any earlier version of itself removed, so editing a
  6687	    // palette keeps its place in the picker rather than moving it to the end.
crates/tervin-app/src/commands.rs:300:pub(crate) async fn blocking<T, F>(f: F) -> Result<T>
   157	        // property of migrating rather than of the order of two lines in this function.
   158	        Self::refuse_a_future_schema(&conn, Some(path))?;
   159	        Self::configure(&conn)?;
   160	        Self::migrate(&mut conn, Some(path))?;
   161	        Ok(Self {
   162	            conn: parking_lot::Mutex::new(conn),
   163	        })
   164	    }
   165	
   166	    /// An ephemeral database, used by tests.
   167	    pub fn open_in_memory() -> Result<Self> {
   168	        let mut conn = Connection::open_in_memory()?;
   169	        Self::configure(&conn)?;
   170	        Self::migrate(&mut conn, None)?;
   171	        Ok(Self {
   172	            conn: parking_lot::Mutex::new(conn),
   173	        })
   174	    }
   175	
   176	    /// What `PRAGMA user_version` says, which is 0 for a file nothing has stamped.
   177	    fn schema_version(conn: &Connection) -> Result<i64> {
   178	        Ok(conn.pragma_query_value(None, "user_version", |row| row.get(0))?)
   179	    }
   180	
   181	    /// Stop before touching a database a newer build wrote.
   182	    ///
   183	    /// `path` is `None` only for an in-memory database, which the process that opens it
   184	    /// creates empty and so cannot reach this. The branch exists anyway, because a
   185	    /// guard that one caller skips is not a guard.
   186	    fn refuse_a_future_schema(conn: &Connection, path: Option<&Path>) -> Result<()> {
  5080	        // `LIKE` with an escape, one an equality — so neither is proved by the other.
  5081	        assert!(commands(
  5082	            &store,
  5083	            BlockFilter {
  5084	                tags: vec![payload.to_string()],
  5085	                ..Default::default()
  5086	            }
  5087	        )
  5088	        .is_empty());
  5089	        assert!(commands(
  5090	            &store,
  5091	            BlockFilter {
  5092	                host: Some(payload.to_string()),
  5093	                ..Default::default()
  5094	            }
  5095	        )
  5096	        .is_empty());
  5097	
  5098	        // "It returned rows" is the weak half: a statement that ran the payload would
  5099	        // also return cleanly. The schema and the rows are what say it did not.

hook: PostToolUse
hook: PostToolUse
exec
/bin/zsh -lc "rg -n 'fn execute_batch|fn execute<P|impl Drop for Transaction|DropBehavior::Rollback|sqlite3_prepare_v[23]|DEFAULT_BUSY_TIMEOUT' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/{lib,inner_connection,transaction}.rs" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs:128:            drop_behavior: DropBehavior::Rollback,
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs:226:            DropBehavior::Rollback => self.rollback_(),
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs:243:impl Drop for Transaction<'_> {
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs:258:            drop_behavior: DropBehavior::Rollback,
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs:352:            DropBehavior::Rollback => self.rollback().and_then(|()| self.commit_()),
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/transaction.rs:726:            sp.set_drop_behavior(DropBehavior::Rollback);
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/inner_connection.rs:226:                        rc = ffi::sqlite3_prepare_v3(
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/inner_connection.rs:247:                    ffi::sqlite3_prepare_v3(
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/lib.rs:548:    pub fn execute_batch(&self, sql: &str) -> Result<()> {
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/lib.rs:620:    pub fn execute<P: Params>(&self, sql: &str, params: P) -> Result<usize> {
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/lib.rs:1270:    /// [sqlite3_prepare_v3](https://sqlite.org/c3ref/c_prepare_dont_log.html) for details.
/Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/rusqlite-0.40.2/src/lib.rs:1499:                ffi::sqlite3_prepare_v2(

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse Completed
hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse Completed
exec
/bin/zsh -lc "python3 -B -c 'from pathlib import Path
import re, sqlite3

store = Path(\"crates/block-engine/src/store.rs\").read_text()
plan = Path(\"specs/055-restore-after-restart/plan.md\").read_text()
batch = re.search(r'\\''tx.execute_batch\\(\\s*r#\"(.*?)\"#,'\\'', store, re.S)[1]
new = re.search(r'\\''\\x60{3}sql\\n(CREATE TABLE IF NOT EXISTS pane_scrollback_sealed.*?)\\n\\x60{3}'\\'', plan, re.S)[1]
old_schema = re.search(r'\\''const OLD_SCHEMA: &str = r#\"(.*?)\"#;'\\'', store, re.S)[1]
old_write = re.search(r'\\''\"(INSERT OR REPLACE INTO pane_scrollback .*?VALUES \\(\\?1, \\?2, \\?3, \\?4, \\?5\\))\"'\\'', store, re.S)[1]
post_batch = re.search(r'\\''tx.execute_batch\\(\\s*\"(-- A Task.*?runs_task_spec_seq ON runs\\(task_id, spec_hash, seq\\);)\",'\\'', store, re.S)[1]
reindex = re.search(r'\\''conn.execute_batch\\(\\s*\"(DELETE FROM annotations_fts;.*?)\",'\\'', store, re.S)[1]

def migrate(conn, upgrade):
    conn.execute(\"PRAGMA foreign_keys = ON\")
    conn.execute(\"PRAGMA temp_store = MEMORY\")
    conn.executescript(\"BEGIN IMMEDIATE;\\n\" + batch + (new if upgrade else \"\"))
    if upgrade:
        conn.execute(\"DELETE FROM pane_scrollback\")
    for table, name in [(\"threads\", \"resume_id\"), (\"runs\", \"task_id\"), (\"runs\", \"spec_hash\")]:
        if name not in columns(conn, table):
            conn.execute(f\"ALTER TABLE {table} ADD COLUMN {name} TEXT\")
    for sql in (post_batch + reindex).split(\";\"):
        if sql.strip():
            conn.execute(sql)
    if conn.execute(\"PRAGMA user_version\").fetchone() "'!= (2,):
        conn.execute("PRAGMA user_version=2")
    conn.commit()

def columns(conn, obj):
    return [row[0] for row in conn.execute("SELECT name FROM pragma_table_info(?) ORDER BY cid", (obj,))]

def shape(conn):
    return {(kind, name): columns(conn, name)
            for kind, name in conn.execute("SELECT type,name FROM sqlite_master WHERE name NOT LIKE '"'\\''sqlite_%'\\''\")}

def refuse(conn, key):
    try:
        conn.execute(old_write, (key, \"2026-11-19\", \"/bin/zsh\", None, \"probe\"))
    except sqlite3.IntegrityError as e:
        assert \"this build cannot write it\" in str(e), e
        conn.rollback()
        return str(e)
    raise AssertionError(\"legacy write accepted\")

print(\"System SQLite\", sqlite3.sqlite_version)
uri = \"file:round2probe?mode=memory&cache=shared\"
legacy = sqlite3.connect(uri, uri=True)
migrate(legacy, False)
legacy.execute(old_write, (\"p\", \"2026-11-19\", \"/bin/zsh\", None, \"old\"))
legacy.commit()
new_conn = sqlite3.connect(uri, uri=True)
migrate(new_conn, True)
print(\"legacy rows after migration:\", new_conn.execute(\"SELECT count(*) FROM pane_scrollback\").fetchone())
print(\"pre-opened legacy exact statement:\", refuse(legacy, \"p\"))
legacy_later = sqlite3.connect(uri, uri=True)
migrate(legacy_later, False)
print(\"later legacy exact statement after old batch:\", refuse(legacy_later, \"p\"))
print(\"schema version after old batch:\", legacy_later.execute(\"PRAGMA user_version\").fetchone())
assert shape(new_conn) == shape(legacy_later)

fresh = sqlite3.connect(\":memory:\")
migrate(fresh, True)
adopted_sql = sqlite3.connect(\":memory:\")
adopted_sql.executescript(old_schema)
migrate(adopted_sql, True)
assert shape(fresh) == shape(adopted_sql)
print(\"shape matches fresh vs OLD_SCHEMA:\", len(shape(fresh)))
fixture = sqlite3.connect(\"file:crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3?mode=ro&immutable=1\", uri=True)
adopted_file = sqlite3.connect(\":memory:\")
fixture.backup(adopted_file)
print(\"ledger fixture old stamp:\", adopted_file.execute(\"PRAGMA user_version\").fetchone())
migrate(adopted_file, True)
assert shape(fresh) == shape(adopted_file)
print(\"shape matches fresh vs committed schema-1 fixture:\", len(shape(fresh)))
print(\"fresh and both adopted schemas refuse the exact statement:\", *(refuse(conn,\"p\") for conn in [fresh,adopted_sql,adopted_file]))'" in /Users/quintinbotes/Projects/tervin-restore
 exited 1 in 49ms:
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-L1PxcAnJ' (errno=Operation not permitted)
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-BbNAT1PA' (errno=Operation not permitted)
System SQLite 3.54.0
legacy rows after migration: (0,)
pre-opened legacy exact statement: saved terminal output is sealed since spec 055; this build cannot write it
later legacy exact statement after old batch: saved terminal output is sealed since spec 055; this build cannot write it
schema version after old batch: (2,)
shape matches fresh vs OLD_SCHEMA: 56
ledger fixture old stamp: (1,)
Traceback (most recent call last):
  File "<string>", line 73, in <module>
AssertionError

hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse Completed
exec
/bin/zsh -lc "python3 -B -c 'from pathlib import Path
import re, sqlite3

store = Path(\"crates/block-engine/src/store.rs\").read_text()
plan = Path(\"specs/055-restore-after-restart/plan.md\").read_text()
batch = re.search(r'\\''tx.execute_batch\\(\\s*r#\"(.*?)\"#,'\\'', store, re.S)[1]
new = re.search(r'\\''\\x60{3}sql\\n(CREATE TABLE IF NOT EXISTS pane_scrollback_sealed.*?)\\n\\x60{3}'\\'', plan, re.S)[1]
old_schema = re.search(r'\\''const OLD_SCHEMA: &str = r#\"(.*?)\"#;'\\'', store, re.S)[1]
old_write = re.search(r'\\''\"(INSERT OR REPLACE INTO pane_scrollback .*?VALUES \\(\\?1, \\?2, \\?3, \\?4, \\?5\\))\"'\\'', store, re.S)[1]
post_batch = re.search(r'\\''tx.execute_batch\\(\\s*\"(-- A Task.*?runs_task_spec_seq ON runs\\(task_id, spec_hash, seq\\);)\",'\\'', store, re.S)[1]
reindex = re.search(r'\\''conn.execute_batch\\(\\s*\"(DELETE FROM annotations_fts;.*?)\",'\\'', store, re.S)[1]

def migrate(conn, upgrade):
    conn.execute(\"PRAGMA foreign_keys = ON\")
    conn.execute(\"PRAGMA temp_store = MEMORY\")
    conn.executescript(\"BEGIN IMMEDIATE;\\n\" + batch + (new if upgrade else \"\"))
    if upgrade:
        conn.execute(\"DELETE FROM pane_scrollback\")
    for table, name in [(\"threads\", \"resume_id\"), (\"runs\", \"task_id\"), (\"runs\", \"spec_hash\")]:
        if name not in columns(conn, table):
            conn.execute(f\"ALTER TABLE {table} ADD COLUMN {name} TEXT\")
    for sql in (post_batch + reindex).split(\";\"):
        if sql.strip():
            conn.execute(sql)
    if conn.execute(\"PRAGMA user_version\").fetchone() "'!= (2,):
        conn.execute("PRAGMA user_version=2")
    conn.commit()

def columns(conn, obj):
    return [row[0] for row in conn.execute("SELECT name FROM pragma_table_info(?) ORDER BY cid", (obj,))]

def shape(conn):
    return {(kind, name): columns(conn, name)
            for kind, name in conn.execute("SELECT type,name FROM sqlite_master WHERE name NOT LIKE '"'\\''sqlite_%'\\''\")}

def refuse(conn, key):
    try:
        conn.execute(old_write, (key, \"2026-11-19\", \"/bin/zsh\", None, \"probe\"))
    except sqlite3.IntegrityError as e:
        assert \"this build cannot write it\" in str(e), e
        conn.rollback()
        return str(e)
    raise AssertionError(\"legacy write accepted\")

print(\"System SQLite\", sqlite3.sqlite_version)
uri = \"file:round2probe?mode=memory&cache=shared\"
legacy = sqlite3.connect(uri, uri=True)
migrate(legacy, False)
legacy.execute(old_write, (\"p\", \"2026-11-19\", \"/bin/zsh\", None, \"old\"))
legacy.commit()
new_conn = sqlite3.connect(uri, uri=True)
migrate(new_conn, True)
print(\"legacy rows after migration:\", new_conn.execute(\"SELECT count(*) FROM pane_scrollback\").fetchone())
print(\"pre-opened legacy exact statement:\", refuse(legacy, \"p\"))
legacy_later = sqlite3.connect(uri, uri=True)
migrate(legacy_later, False)
print(\"later legacy exact statement after old batch:\", refuse(legacy_later, \"p\"))
print(\"schema version after old batch:\", legacy_later.execute(\"PRAGMA user_version\").fetchone())
assert shape(new_conn) == shape(legacy_later)

fresh = sqlite3.connect(\":memory:\")
migrate(fresh, True)
adopted_sql = sqlite3.connect(\":memory:\")
adopted_sql.executescript(old_schema)
migrate(adopted_sql, True)
assert shape(fresh) == shape(adopted_sql)
print(\"shape matches fresh vs OLD_SCHEMA:\", len(shape(fresh)))
fixture = sqlite3.connect(\"file:crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3?mode=ro&immutable=1\", uri=True)
adopted_file = sqlite3.connect(\":memory:\")
fixture.backup(adopted_file)
print(\"ledger fixture old stamp:\", adopted_file.execute(\"PRAGMA user_version\").fetchone())
migrate(adopted_file, True)
expected, observed = shape(fresh), shape(adopted_file)
for key in sorted(set(expected) | set(observed)):
    if expected.get(key) "'!= observed.get(key):
        print("fixture difference:", key, "fresh:", expected.get(key), "adopted:", observed.get(key))
assert shape(fresh)[("trigger","pane_scrollback_retired")] == observed[("trigger","pane_scrollback_retired")]
print("fresh and both adopted schemas refuse the exact statement:", *(refuse(conn,"p") for conn in [fresh,adopted_sql,adopted_file]))'"'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-u6p2D0By' (errno=Operation not permitted)
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-1SdCY4c8' (errno=Operation not permitted)
System SQLite 3.54.0
legacy rows after migration: (0,)
pre-opened legacy exact statement: saved terminal output is sealed since spec 055; this build cannot write it
later legacy exact statement after old batch: saved terminal output is sealed since spec 055; this build cannot write it
schema version after old batch: (2,)
shape matches fresh vs OLD_SCHEMA: 56
ledger fixture old stamp: (1,)
fixture difference: ('index', 'threads_resume') fresh: None adopted: []
fresh and both adopted schemas refuse the exact statement: saved terminal output is sealed since spec 055; this build cannot write it saved terminal output is sealed since spec 055; this build cannot write it saved terminal output is sealed since spec 055; this build cannot write it

hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
web search: 
hook: PreToolUse Completed
exec
/bin/zsh -lc "rg -n 'SQLITE_PRIVATE int sqlite3RunVacuum|SQLITE_PRIVATE int sqlite3BtreeCopyFile|SQLITE_PRIVATE int sqlite3WalClose\\(|SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction|case OP_Transaction:|sqlite3BtreeBeginTrans\\(pBt' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
17164:SQLITE_PRIVATE int sqlite3BtreeCopyFile(Btree *, Btree *);
22156:SQLITE_PRIVATE int sqlite3RunVacuum(char**, sqlite3*, int, sqlite3_value*);
59525:SQLITE_PRIVATE int sqlite3WalClose(Wal *pWal, sqlite3*, int sync_flags, int, u8 *);
59548:SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction(Wal *pWal);
69943:SQLITE_PRIVATE int sqlite3WalClose(
71135:SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction(Wal *pWal){
84649:  rc = sqlite3BtreeBeginTrans(pBtree, 0, 0);
84653:      rc = sqlite3BtreeBeginTrans(pBtree, 2, 0);
85437:SQLITE_PRIVATE int sqlite3BtreeCopyFile(Btree *pTo, Btree *pFrom){
88642:        case OP_Transaction: {
100577:case OP_Transaction: {
100603:    rc = sqlite3BtreeBeginTrans(pBt, pOp->p2, &iMeta);
148275:      rc = sqlite3BtreeBeginTrans(pBt, 0, 0);
192239:        rc = sqlite3BtreeBeginTrans(pBt, 0, 0);
192293:          rc = sqlite3BtreeBeginTrans(pBt, 0, 0);
192328:      rc = sqlite3BtreeBeginTrans(pBt, 0, 0);
232777:    if( pBt ) rc = sqlite3BtreeBeginTrans(pBt, 1, 0);

hook: PostToolUse
exec
/bin/zsh -lc "rg -n 'set.*retention|prune_history|RETENTION_KEY|DEFAULT_RETENTION_DAYS' crates/tervin-app/src/{state,commands}.rs; rg -n 'VACUUM|sqlite_master|sqlite_schema|\\.dump|\\.backup|raw_connection\\(' crates/block-engine/src crates/tervin-app/src" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
crates/tervin-app/src/state.rs:1182:            .kv_get(RETENTION_KEY)
crates/tervin-app/src/state.rs:1186:            .unwrap_or(DEFAULT_RETENTION_DAYS);
crates/tervin-app/src/state.rs:1193:            match crate::tasks::prune_history(&tasks, &store, &handoff_snapshots, retention) {
crates/tervin-app/src/state.rs:1438:            .kv_get(RETENTION_KEY)
crates/tervin-app/src/state.rs:1442:            .unwrap_or(DEFAULT_RETENTION_DAYS)
crates/tervin-app/src/state.rs:1924:pub const DEFAULT_RETENTION_DAYS: u32 = 30;
crates/tervin-app/src/state.rs:1927:pub const RETENTION_KEY: &str = "history.retention_days";
crates/tervin-app/src/commands.rs:6084:        default_days: crate::state::DEFAULT_RETENTION_DAYS,
crates/tervin-app/src/commands.rs:6197:pub async fn history_set_retention(state: State<'_, Arc<AppState>>, days: u32) -> Result<usize> {
crates/tervin-app/src/commands.rs:6203:        .kv_set(crate::state::RETENTION_KEY, &days.to_string())
crates/tervin-app/src/ports.rs:407:            json.dump([os.environ.get('PORT'), os.environ.get('TERVIN_PORT')], record)
crates/tervin-app/src/ports.rs:411:    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
crates/block-engine/src/store.rs:244:            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
crates/block-engine/src/store.rs:3304:    /// reviewer can read in a diff, so it is `sqlite3 <path> .dump` that shows what is in
crates/block-engine/src/store.rs:3760:                    "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name IN
crates/block-engine/src/store.rs:4546:            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
crates/block-engine/src/store.rs:4831:            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
crates/block-engine/src/store.rs:5276:    /// Names and columns rather than the `sql` text in `sqlite_master`, because
crates/block-engine/src/store.rs:5284:            .prepare("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
crates/block-engine/src/store.rs:5774:                "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",

hook: PostToolUse
exec
/bin/zsh -lc "rg -n 'threads_resume|OLD_SCHEMA|ledger-schema-1' crates/block-engine/src/store.rs crates/block-engine/tests crates/block-engine/src/lib.rs; rg -n '"'^[ '"\\t]*(DROP|ALTER|INSERT|DELETE|UPDATE|REPLACE) ' crates/block-engine/src/store.rs | awk -F: '"'$1>=295 && $1<=740'"'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
crates/block-engine/src/store.rs:746:        conn.execute_batch("CREATE INDEX IF NOT EXISTS threads_resume ON threads(resume_id);")?;
crates/block-engine/src/store.rs:3309:        "/tests/fixtures/ledger-schema-1.sqlite3"
crates/block-engine/src/store.rs:5238:    const OLD_SCHEMA: &str = r#"
crates/block-engine/src/store.rs:5364:            conn.execute_batch(OLD_SCHEMA).unwrap();
crates/block-engine/src/store.rs:5609:            conn.execute_batch(OLD_SCHEMA).unwrap();
crates/block-engine/src/store.rs:5686:        "/tests/fixtures/ledger-schema-1.sqlite3"
681:             INSERT INTO annotations_fts (annotation_id, block_id, text)

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
web search: 'end mark'
hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "rg -n '"'^#define SQLITE_VERSION |''^SQLITE_PRIVATE int sqlite3RunVacuum|''^int sqlite3RunVacuum|''^SQLITE_PRIVATE int sqlite3WalClose|''^SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction'"' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c; rg -n 'Copy the contents of the temporary database|when one is operating in WAL|does not work in WAL|No-op if|abandon the current snapshot' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c | head -24" in /Users/quintinbotes/Projects/tervin-restore
hook: PostToolUse
 succeeded in 8ms:
470:#define SQLITE_VERSION        "3.53.2"
22156:SQLITE_PRIVATE int sqlite3RunVacuum(char**, sqlite3*, int, sqlite3_value*);
59525:SQLITE_PRIVATE int sqlite3WalClose(Wal *pWal, sqlite3*, int sync_flags, int, u8 *);
59548:SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction(Wal *pWal);
69943:SQLITE_PRIVATE int sqlite3WalClose(
71135:SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction(Wal *pWal){

exec
/bin/zsh -lc "nl -ba crates/block-engine/src/store.rs | sed -n '718,751p;4530,4566p;4815,4851p;5681,5750p;6193,6275p'; nl -ba crates/tervin-app/src/commands.rs | sed -n '295,313p;6191,6228p'" in /Users/quintinbotes/Projects/tervin-restore
exec
/bin/zsh -lc "nl -ba docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round2.txt | sed -n '1,150p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
     1	This review is a safeguard the owner of this repository wrote for their own project. CLAUDE.md
     2	requires a written plan and a review before the SQLite schema in block-engine changes, so that a
     3	change to what the workspace database stores, and how, is checked before any code exists. The
     4	feature under review is the owner's own: spec 055, restore after a restart. You are reviewing,
     5	read-only, a design in the repository in the current directory. Change no file. This is a design
     6	and correctness review before code is written.
     7	
     8	This is round 2 of at most three. Round 1 ran on 2026-11-19 with
     9	docs/superpowers/plans/2026-11-17-055-review-brief-sqlite-schema.txt and said NO-GO; its record is
    10	specs/055-restore-after-restart/reviews/sqlite-schema-round1.md. The owner's rule for converging is
    11	to take a feature out rather than add mechanism, so several answers narrow what spec 055 claims
    12	instead of adding machinery. Judge each answer against what the documents now claim.
    13	
    14	Read the head of branch spec-055-restore-after-restart; every line cited here is its line. Read
    15	CLAUDE.md first (the honesty rule). Then:
    16	- specs/055-restore-after-restart/plan.md lines 18-29 (round 1 findings S1-S4 and their answers),
    17	  55-69 (what 055 no longer does), 165-194 (section 5, the schema) and 117-163 (section 4, the
    18	  seal, for the store API's callers). Lines 151-153 say what switching restore off deletes.
    19	- specs/055-restore-after-restart/spec.md lines 79-92 (US3, especially AS6), 158-159 (FR-006,
    20	  FR-007) and 182-201 (Not claimed).
    21	- crates/block-engine/src/store.rs lines 20-79 (SCHEMA_VERSION, ADOPTED_VERSION, UPGRADES and the
    22	  doctrine above them), 138-160 (Store::open), 186-200 (the future-schema refusal), 251-285
    23	  (configure), 286-300 and 596-636 (migrate: the IMMEDIATE transaction, the additive batch with the
    24	  existing triggers runs_refuse_update and runs_refuse_delete, the stamp and the commit), 678-
    25	  (reindex_annotations, which runs on every open), 480-489 (pane_scrollback), 2258-2354 (today's
    26	  scrollback functions; the old write is INSERT OR REPLACE at 2285), 5353 (the adoption shape
    27	  test), 5559 (no_upgrade_step_is_numbered_above_the_schema_version) and 6076- (the scrollback
    28	  tests).
    29	- crates/tervin-app/src/state.rs lines 1202-1206 (the startup prune) and
    30	  crates/tervin-app/src/mcp_server.rs line 649 (a second process that opens the same file).
    31	- ui/src/lib/store.ts lines 5436-5443 (the off branch of saveSession, which runs on every save
    32	  while restore is off) and 5472-5479 (a failed scrollback save is discarded).
    33	
    34	THE REVISED DESIGN, IN SHORT (plan.md section 5 is the authority):
    35	1. No version bump. SCHEMA_VERSION stays 2 and UPGRADES stays empty.
    36	2. In the additive batch inside migrate's IMMEDIATE transaction: CREATE TABLE IF NOT EXISTS
    37	   pane_scrollback_sealed (pane_key TEXT PRIMARY KEY, saved_at TEXT NOT NULL, program TEXT, cwd
    38	   TEXT, nonce BLOB NOT NULL, sealed BLOB NOT NULL); an index on saved_at; and CREATE TRIGGER IF
    39	   NOT EXISTS pane_scrollback_retired BEFORE INSERT ON pane_scrollback BEGIN SELECT RAISE(ABORT,
    40	   '...'); END. No key id column: the key has one fixed Keychain account (plan.md 123-136).
    41	3. After the batch, in the same transaction, on every open: DELETE FROM pane_scrollback. A no-op
    42	   once the table is empty, after the precedent of reindex_annotations.
    43	4. No secure_delete, no VACUUM, no checkpoint verification, no cleanup-pending flag, and no record
    44	   of which panes lost a row. In their place the claim is narrowed: earlier plaintext rows are
    45	   deleted and no build can add one; their bytes are not claimed gone from free pages or the WAL;
    46	   VACUUM with Tervin closed removes them; Settings and SECURITY.md say so; a pane says only that it
    47	   is a new shell.
    48	5. Store API: save_sealed_scrollback, load_sealed_scrollback (with today's program filter),
    49	   any_sealed_scrollback, retain_sealed_scrollback, prune_sealed_scrollback. The plaintext save,
    50	   load, retain and prune are removed; the startup prune moves to the sealed table.
    51	6. Tests named in plan.md lines 192-194 and tasks.md T012, on real files with a second connection.
    52	
    53	ROUND 1 FINDINGS. For each, answer CLOSED or OPEN against the revised design. OPEN needs a
    54	concrete input: a database file in a stated state, a sequence of opens by named builds, a
    55	statement, and what follows from it in the revised design as written.
    56	- S1 (P1): plaintext a prune freed before the upgrade survives on the freelist. Answer: narrowed;
    57	  plan.md line 26.
    58	- S2 (P1): a committed stamp with a failed TRUNCATE checkpoint leaves plaintext in the WAL and the
    59	  next open skips the step. Answer: narrowed, and there is no stamp or step; plan.md line 27.
    60	- S3 (P1): an already-open schema-2 app writes plaintext after the upgrade. Answer: changed, the
    61	  trigger, which also stands in for the version bump; plan.md line 28.
    62	- S4 (P2): a migrated pane loses the reason its output is missing. Answer: narrowed; plan.md line
    63	  29.
    64	
    65	QUESTIONS:
    66	1. Does the trigger abort the statement a schema-2 build actually runs (INSERT OR REPLACE INTO
    67	   pane_scrollback, store.rs:2285), on a connection that was opened before this build installed
    68	   the trigger, and on one opened after? Name any write path into pane_scrollback that does not
    69	   pass through an INSERT.
    70	2. With the trigger in the file, does anything still need the version bump round 1 kept? A
    71	   schema-2 build opening the file runs its own batch: does anything in it remove, replace or
    72	   fail on the new table, index or trigger?
    73	3. Is a DELETE inside migrate on every open correct under the busy timeout and the IMMEDIATE
    74	   transaction, including when tervin mcp (mcp_server.rs:649) opens the file at the same time?
    75	4. Does the adoption argument at store.rs:41-57 and the shape test at 5353 still hold with a new
    76	   trigger in the batch, for a fresh file and a file adopted from the schema-1 fixture?
    77	5. Does the narrowed claim in spec.md US3 AS6 and Not claimed say no more than the design does?
    78	   Name a sentence a person could read as a stronger promise.
    79	6. Is anything else in block-engine or tervin-app reading or writing pane_scrollback that the
    80	   design misses?
    81	
    82	A P1 or a P2 must name a concrete input and what follows from it in the design as written. Only
    83	an OPEN round 1 finding, or a new P1 or P2, with a concrete input blocks GO. Anything without
    84	one is a P3, which is recorded and does not block. End with GO or NO-GO for starting code on this
    85	design and, for NO-GO, the smallest change that would make it GO.

 succeeded in 0ms:
   718	        // identifiers. So a column that has to be decided at run time is not a
   719	        // parameter — it is a lookup against a fixed list, resolved before it reaches
   720	        // either string.
   721	        for (table, column, definition) in ADDED {
   722	            // `{table}` is `ADDED.0`, a literal. This statement alone could bind it —
   723	            // `pragma_table_info(?)` does accept a parameter — but binding only here
   724	            // would leave the `ALTER TABLE` below taking the same name from the same
   725	            // constant, which is a guard that looks total and is not. The constant is
   726	            // the invariant; the shape of this statement is not.
   727	            let exists: bool = conn
   728	                .prepare(&format!("SELECT * FROM pragma_table_info('{table}')"))?
   729	                .query_map([], |r| r.get::<_, String>("name"))?
   730	                .filter_map(std::result::Result::ok)
   731	                .any(|name| name == *column);
   732	            if !exists {
   733	                // All three come from `ADDED`. `definition` is SQL rather than a value
   734	                // — `TEXT`, `INTEGER NOT NULL DEFAULT 0` — so this line cannot be
   735	                // parameterised even in principle, and a `definition` that came from
   736	                // outside this file would be a statement written by whoever supplied it.
   737	                conn.execute_batch(&format!(
   738	                    "ALTER TABLE {table} ADD COLUMN {column} {definition};"
   739	                ))?;
   740	            }
   741	        }
   742	
   743	        // Only now that the column is guaranteed to exist. Creating this index in the
   744	        // batch above would fail on an upgrade — the table is not recreated, so the
   745	        // column is not there yet, and `Store::open` would error before the ALTER ran.
   746	        conn.execute_batch("CREATE INDEX IF NOT EXISTS threads_resume ON threads(resume_id);")?;
   747	
   748	        // Backfill from the JSON the column was denormalised out of, so an upgrade
   749	        // can match existing Threads rather than starting duplicates for sessions
   750	        // that are already recorded.
   751	        conn.execute_batch(
  4530	    }
  4531	
  4532	    fn find_blocks(store: &Store, text: &str) -> usize {
  4533	        store
  4534	            .query_blocks(&BlockFilter {
  4535	                text: Some(text.to_string()),
  4536	                ..Default::default()
  4537	            })
  4538	            .unwrap()
  4539	            .len()
  4540	    }
  4541	
  4542	    /// The tables the database actually has, read back rather than assumed.
  4543	    fn tables(store: &Store) -> Vec<String> {
  4544	        let conn = store.conn.lock();
  4545	        let mut stmt = conn
  4546	            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  4547	            .unwrap();
  4548	        stmt.query_map([], |r| r.get::<_, String>(0))
  4549	            .unwrap()
  4550	            .collect::<rusqlite::Result<Vec<String>>>()
  4551	            .unwrap()
  4552	    }
  4553	
  4554	    #[test]
  4555	    fn an_adversarial_search_query_cannot_change_what_the_statement_means() {
  4556	        let dir = tempfile::tempdir().unwrap();
  4557	        let store = on_disk(&dir);
  4558	        let seeded = block("echo hi", "hi there");
  4559	        store.upsert_block(&seeded).unwrap();
  4560	        store
  4561	            .append_event(&prompt("what does this do"), None)
  4562	            .unwrap();
  4563	
  4564	        let schema = tables(&store);
  4565	        assert!(
  4566	            schema.contains(&"blocks".to_string()),
  4815	        let mut out: Vec<String> = store
  4816	            .query_blocks(&filter)
  4817	            .unwrap()
  4818	            .into_iter()
  4819	            .map(|b| b.command)
  4820	            .collect();
  4821	        // Two Blocks written in the same millisecond come back in whatever order the
  4822	        // index yields, and nothing here is a claim about ordering.
  4823	        out.sort();
  4824	        out
  4825	    }
  4826	
  4827	    /// The tables the database actually has, read back rather than assumed.
  4828	    fn tables(store: &Store) -> Vec<String> {
  4829	        let conn = store.conn.lock();
  4830	        let mut stmt = conn
  4831	            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  4832	            .unwrap();
  4833	        stmt.query_map([], |r| r.get::<_, String>(0))
  4834	            .unwrap()
  4835	            .collect::<rusqlite::Result<Vec<String>>>()
  4836	            .unwrap()
  4837	    }
  4838	
  4839	    /// Run git in `dir`, or `None` when git is not installed.
  4840	    ///
  4841	    /// A contributor without git should not see a red suite — the same rule the PTY
  4842	    /// tests follow about `vim`.
  4843	    fn git(dir: &Path, args: &[&str]) -> Option<String> {
  4844	        let out = std::process::Command::new("git")
  4845	            .args(args)
  4846	            .current_dir(dir)
  4847	            // The contributor's own git configuration is not part of any claim here, and
  4848	            // a test that read it would pass or fail on a setting the test never mentions
  4849	            // — `commit.gpgsign = true` alone would break the commit below. So the
  4850	            // committer comes from the environment rather than from a config file, and
  4851	            // both config files are read out of the picture. Nothing the user owns is
  5681	    /// The committed schema-1 workspace file: every table, the attribution columns
  5682	    /// `task_id` and `spec_hash` missing, stamped 1. The same file `tests` reads for the
  5683	    /// ledger; that module's own constant is private to it.
  5684	    const SCHEMA_1: &str = concat!(
  5685	        env!("CARGO_MANIFEST_DIR"),
  5686	        "/tests/fixtures/ledger-schema-1.sqlite3"
  5687	    );
  5688	
  5689	    fn schema_1_copy(dir: &Path) -> PathBuf {
  5690	        let path = dir.join("workspace.db");
  5691	        std::fs::copy(SCHEMA_1, &path).unwrap();
  5692	        path
  5693	    }
  5694	
  5695	    /// Test threads that have met a held write lock, by thread name. A busy handler is a
  5696	    /// plain `fn` and can reach nothing but statics, and the tests in this binary run in
  5697	    /// parallel, so each test names its own threads and looks only for those.
  5698	    static WAITED: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
  5699	
  5700	    thread_local! {
  5701	        /// How many five-millisecond retries this thread's busy handler allows: the short
  5702	        /// busy timeout each waiting opener sets on its own connection.
  5703	        static PATIENCE: std::cell::Cell<i32> = const { std::cell::Cell::new(0) };
  5704	    }
  5705	
  5706	    fn note_the_wait(tries: i32) -> bool {
  5707	        if tries == 0 {
  5708	            let name = std::thread::current().name().unwrap_or("").to_string();
  5709	            WAITED.lock().unwrap().push(name);
  5710	        }
  5711	        std::thread::sleep(std::time::Duration::from_millis(5));
  5712	        tries < PATIENCE.with(std::cell::Cell::get)
  5713	    }
  5714	
  5715	    /// Open `path` as a second opener would, and migrate it, on a connection whose busy
  5716	    /// handler says when it starts waiting and gives up after `patience` retries.
  5717	    fn open_waiting(path: &Path, patience: i32) -> Result<()> {
  5718	        let mut conn = Connection::open(path)?;
  5719	        Store::configure(&conn)?;
  5720	        PATIENCE.with(|p| p.set(patience));
  5721	        conn.busy_handler(Some(note_the_wait))?;
  5722	        Store::migrate(&mut conn, Some(path))
  5723	    }
  5724	
  5725	    /// An opener on a thread of its own, named so `until_waiting` can find it.
  5726	    fn opener(name: &str, path: &Path, patience: i32) -> std::thread::JoinHandle<Result<()>> {
  5727	        let path = path.to_path_buf();
  5728	        std::thread::Builder::new()
  5729	            .name(name.to_string())
  5730	            .spawn(move || open_waiting(&path, patience))
  5731	            .unwrap()
  5732	    }
  5733	
  5734	    /// Block until every named thread has met the lock.
  5735	    fn until_waiting(names: &[&str]) {
  5736	        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
  5737	        while !names
  5738	            .iter()
  5739	            .all(|name| WAITED.lock().unwrap().iter().any(|w| w == name))
  5740	        {
  5741	            assert!(
  5742	                std::time::Instant::now() < deadline,
  5743	                "{names:?} never reached the lock"
  5744	            );
  5745	            std::thread::sleep(std::time::Duration::from_millis(2));
  5746	        }
  5747	    }
  5748	
  5749	    /// A connection holding the write lock, standing in for whatever else is writing.
  5750	    fn holder(path: &Path) -> Connection {
  6193	        for key in ["a", "b", "c"] {
  6194	            store.save_scrollback(key, None, None, "x").unwrap();
  6195	        }
  6196	
  6197	        let removed = store
  6198	            .retain_scrollback(&["a".to_string(), "c".to_string()])
  6199	            .unwrap();
  6200	        assert_eq!(removed, 1);
  6201	        assert!(store.load_scrollback("a", None).unwrap().is_some());
  6202	        assert!(store.load_scrollback("b", None).unwrap().is_none());
  6203	        assert!(store.load_scrollback("c", None).unwrap().is_some());
  6204	    }
  6205	
  6206	    #[test]
  6207	    fn retaining_nothing_clears_everything() {
  6208	        // The case that matters: session restore turned off should not leave old
  6209	        // terminal output sitting on disk.
  6210	        let store = Store::open_in_memory().unwrap();
  6211	        store.save_scrollback("a", None, None, "x").unwrap();
  6212	        assert_eq!(store.retain_scrollback(&[]).unwrap(), 1);
  6213	        assert!(store.load_scrollback("a", None).unwrap().is_none());
  6214	    }
  6215	
  6216	    #[test]
  6217	    fn pruning_respects_the_retention_window_and_forever_means_forever() {
  6218	        let store = Store::open_in_memory().unwrap();
  6219	        store.save_scrollback("recent", None, None, "x").unwrap();
  6220	
  6221	        // Nothing is old enough yet.
  6222	        assert_eq!(store.prune_scrollback(30).unwrap(), 0);
  6223	        // 0 days is "keep indefinitely", not "delete everything" — the same meaning the
  6224	        // history retention control uses, and getting it backwards would silently
  6225	        // destroy data.
  6226	        assert_eq!(store.prune_scrollback(0).unwrap(), 0);
  6227	        assert!(store.load_scrollback("recent", None).unwrap().is_some());
  6228	    }
  6229	
  6230	    #[test]
  6231	    fn a_pane_with_no_saved_output_simply_has_none() {
  6232	        let store = Store::open_in_memory().unwrap();
  6233	        assert_eq!(store.load_scrollback("never-seen", None).unwrap(), None);
  6234	    }
  6235	}
  6236	
  6237	/// Saved commands: storage, replacement, and ranking.
  6238	#[cfg(test)]
  6239	mod saved_command_tests {
  6240	    use super::*;
  6241	    use crate::saved::SavedCommand;
  6242	
  6243	    fn cmd(name: &str, template: &str) -> SavedCommand {
  6244	        SavedCommand {
  6245	            id: format!("sc_{name}"),
  6246	            name: name.to_string(),
  6247	            template: template.to_string(),
  6248	            description: None,
  6249	            uses: 0,
  6250	        }
  6251	    }
  6252	
  6253	    #[test]
  6254	    fn round_trips_a_saved_command() {
  6255	        let store = Store::open_in_memory().unwrap();
  6256	        store
  6257	            .upsert_saved_command(&cmd("deploy", "deploy {{env:staging}}"))
  6258	            .unwrap();
  6259	
  6260	        let all = store.saved_commands().unwrap();
  6261	        assert_eq!(all.len(), 1);
  6262	        assert_eq!(all[0].name, "deploy");
  6263	        assert_eq!(all[0].template, "deploy {{env:staging}}");
  6264	    }
  6265	
  6266	    #[test]
  6267	    fn saving_the_same_name_refines_it_without_resetting_its_use_count() {
  6268	        // Someone tweaking yesterday's command expects to overwrite it, and losing the
  6269	        // ranking as a side effect would push it back down the list for no reason.
  6270	        let store = Store::open_in_memory().unwrap();
  6271	        store.upsert_saved_command(&cmd("deploy", "old")).unwrap();
  6272	        let id = store.saved_commands().unwrap()[0].id.clone();
  6273	        store.record_saved_command_use(&id).unwrap();
  6274	        store.record_saved_command_use(&id).unwrap();
  6275	
   295	/// Run blocking work off the async runtime.
   296	///
   297	/// `pub(crate)` since phase 3: `work.rs` is a second file of `#[tauri::command]`s and
   298	/// every one of them is database work. A second copy of this helper there would be a
   299	/// second answer to the question the module header above opens with.
   300	pub(crate) async fn blocking<T, F>(f: F) -> Result<T>
   301	where
   302	    F: FnOnce() -> Result<T> + Send + 'static,
   303	    T: Send + 'static,
   304	{
   305	    tokio::task::spawn_blocking(f)
   306	        .await
   307	        .map_err(|e| CommandError::new("panic", e))?
   308	}
   309	
   310	// ============================================================ terminal
   311	
   312	/// Everything needed to open a pane.
   313	#[derive(Debug, Deserialize)]
  6191	        .set_notification_prefs(prefs)
  6192	        .map_err(CommandError::from)?;
  6193	    notification_settings(state).await
  6194	}
  6195	
  6196	#[tauri::command]
  6197	pub async fn history_set_retention(state: State<'_, Arc<AppState>>, days: u32) -> Result<usize> {
  6198	    // A year is the ceiling: beyond that the setting is indistinguishable from "keep
  6199	    // everything", which `0` already says more clearly.
  6200	    let days = days.min(365);
  6201	    state
  6202	        .store
  6203	        .kv_set(crate::state::RETENTION_KEY, &days.to_string())
  6204	        .map_err(CommandError::from)?;
  6205	
  6206	    if days == 0 {
  6207	        return Ok(0);
  6208	    }
  6209	    let state = state.inner().clone();
  6210	    blocking(move || {
  6211	        state
  6212	            .handoff_snapshots
  6213	            .prune(&state.store, days)
  6214	            .map_err(CommandError::from)
  6215	    })
  6216	    .await
  6217	}
  6218	
  6219	#[tauri::command]
  6220	pub async fn threads_list(
  6221	    state: State<'_, Arc<AppState>>,
  6222	    limit: usize,
  6223	) -> Result<Vec<tervin_core::thread::Thread>> {
  6224	    let store = state.store.clone();
  6225	    blocking(move || {
  6226	        store
  6227	            .list_threads(limit.min(500))
  6228	            .map_err(CommandError::from)

hook: PostToolUse
hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "sed -n '69940,70004p;71128,71171p;100571,100655p' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
/*
** Close a connection to a log file.
*/
SQLITE_PRIVATE int sqlite3WalClose(
  Wal *pWal,                      /* Wal to close */
  sqlite3 *db,                    /* For interrupt flag */
  int sync_flags,                 /* Flags to pass to OsSync() (or 0) */
  int nBuf,
  u8 *zBuf                        /* Buffer of at least nBuf bytes */
){
  int rc = SQLITE_OK;
  if( pWal ){
    int isDelete = 0;             /* True to unlink wal and wal-index files */

    assert( walAssertLockmask(pWal) );

    /* If an EXCLUSIVE lock can be obtained on the database file (using the
    ** ordinary, rollback-mode locking methods, this guarantees that the
    ** connection associated with this log file is the only connection to
    ** the database. In this case checkpoint the database and unlink both
    ** the wal and wal-index files.
    **
    ** The EXCLUSIVE lock is not released before returning.
    */
    if( zBuf!=0
     && SQLITE_OK==(rc = sqlite3OsLock(pWal->pDbFd, SQLITE_LOCK_EXCLUSIVE))
    ){
      if( pWal->exclusiveMode==WAL_NORMAL_MODE ){
        pWal->exclusiveMode = WAL_EXCLUSIVE_MODE;
      }
      rc = sqlite3WalCheckpoint(pWal, db,
          SQLITE_CHECKPOINT_PASSIVE, 0, 0, sync_flags, nBuf, zBuf, 0, 0
      );
      if( rc==SQLITE_OK ){
        int bPersist = -1;
        sqlite3OsFileControlHint(
            pWal->pDbFd, SQLITE_FCNTL_PERSIST_WAL, &bPersist
        );
        if( bPersist!=1 ){
          /* Try to delete the WAL file if the checkpoint completed and
          ** fsynced (rc==SQLITE_OK) and if we are not in persistent-wal
          ** mode (!bPersist) */
          isDelete = 1;
        }else if( pWal->mxWalSize>=0 ){
          /* Try to truncate the WAL file to zero bytes if the checkpoint
          ** completed and fsynced (rc==SQLITE_OK) and we are in persistent
          ** WAL mode (bPersist) and if the PRAGMA journal_size_limit is a
          ** non-negative value (pWal->mxWalSize>=0).  Note that we truncate
          ** to zero bytes as truncating to the journal_size_limit might
          ** leave a corrupt WAL file on disk. */
          walLimitSize(pWal, 0);
        }
      }
    }

    walIndexClose(pWal, isDelete);
    sqlite3OsClose(pWal->pWalFd);
    if( isDelete ){
      sqlite3BeginBenignMalloc();
      sqlite3OsDelete(pWal->pVfs, pWal->zWalName, 0);
      sqlite3EndBenignMalloc();
    }
    WALTRACE(("WAL%p: closed\n", pWal));
    sqlite3_free((void *)pWal->apWiData);
    sqlite3_free(pWal);
** If another thread or process has written into the database since
** the read transaction was started, then it is not possible for this
** thread to write as doing so would cause a fork.  So this routine
** returns SQLITE_BUSY in that case and no write transaction is started.
**
** There can only be a single writer active at a time.
*/
SQLITE_PRIVATE int sqlite3WalBeginWriteTransaction(Wal *pWal){
  int rc;

#ifdef SQLITE_ENABLE_SETLK_TIMEOUT
  /* If the write-lock is already held, then it was obtained before the
  ** read-transaction was even opened, making this call a no-op.
  ** Return early. */
  if( pWal->writeLock ){
    assert( !memcmp(&pWal->hdr,(void*)pWal->apWiData[0],sizeof(WalIndexHdr)) );
    return SQLITE_OK;
  }
#endif

  /* Cannot start a write transaction without first holding a read
  ** transaction. */
  assert( pWal->readLock>=0 );
  assert( pWal->writeLock==0 && pWal->iReCksum==0 );

  if( pWal->readOnly ){
    return SQLITE_READONLY;
  }

  /* Only one writer allowed at a time.  Get the write lock.  Return
  ** SQLITE_BUSY if unable.
  */
  rc = walLockExclusive(pWal, WAL_WRITE_LOCK, 1);
  if( rc ){
    return rc;
  }
  pWal->writeLock = 1;

  /* If another connection has written to the database file since the
  ** time the read transaction on this connection was started, then
  ** the write is disallowed.
  */
  SEH_TRY {
    if( memcmp(&pWal->hdr, (void *)walIndexHdr(pWal), sizeof(WalIndexHdr))!=0 ){
** cookie in P3 differs from the schema cookie in the database header or
** if the schema generation counter in P4 differs from the current
** generation counter, then an SQLITE_SCHEMA error is raised and execution
** halts.  The sqlite3_step() wrapper function might then reprepare the
** statement and rerun it from the beginning.
*/
case OP_Transaction: {
  Btree *pBt;
  Db *pDb;
  int iMeta = 0;

  assert( p->bIsReader );
  assert( p->readOnly==0 || pOp->p2==0 );
  assert( pOp->p2>=0 && pOp->p2<=2 );
  assert( pOp->p1>=0 && pOp->p1<db->nDb );
  assert( DbMaskTest(p->btreeMask, pOp->p1) );
  assert( rc==SQLITE_OK );
  if( pOp->p2 && (db->flags & (SQLITE_QueryOnly|SQLITE_CorruptRdOnly))!=0 ){
    if( db->flags & SQLITE_QueryOnly ){
      /* Writes prohibited by the "PRAGMA query_only=TRUE" statement */
      rc = SQLITE_READONLY;
    }else{
      /* Writes prohibited due to a prior SQLITE_CORRUPT in the current
      ** transaction */
      rc = SQLITE_CORRUPT;
    }
    goto abort_due_to_error;
  }
  pDb = &db->aDb[pOp->p1];
  pBt = pDb->pBt;

  if( pBt ){
    rc = sqlite3BtreeBeginTrans(pBt, pOp->p2, &iMeta);
    testcase( rc==SQLITE_BUSY_SNAPSHOT );
    testcase( rc==SQLITE_BUSY_RECOVERY );
    if( rc!=SQLITE_OK ){
      if( (rc&0xff)==SQLITE_BUSY ){
        p->pc = (int)(pOp - aOp);
        p->rc = rc;
        goto vdbe_return;
      }
      goto abort_due_to_error;
    }

    if( p->usesStmtJournal
     && pOp->p2
     && (db->autoCommit==0 || db->nVdbeRead>1)
    ){
      assert( sqlite3BtreeTxnState(pBt)==SQLITE_TXN_WRITE );
      if( p->iStatement==0 ){
        assert( db->nStatement>=0 && db->nSavepoint>=0 );
        db->nStatement++;
        p->iStatement = db->nSavepoint + db->nStatement;
      }

      rc = sqlite3VtabSavepoint(db, SAVEPOINT_BEGIN, p->iStatement-1);
      if( rc==SQLITE_OK ){
        rc = sqlite3BtreeBeginStmt(pBt, p->iStatement);
      }

      /* Store the current value of the database handles deferred constraint
      ** counter. If the statement transaction needs to be rolled back,
      ** the value of this counter needs to be restored too.  */
      p->nStmtDefCons = db->nDeferredCons;
      p->nStmtDefImmCons = db->nDeferredImmCons;
    }
  }
  assert( pOp->p5==0 || pOp->p4type==P4_INT32 );
  if( rc==SQLITE_OK
   && pOp->p5
   && (iMeta!=pOp->p3 || pDb->pSchema->iGeneration!=pOp->p4.i)
  ){
    /*
    ** IMPLEMENTATION-OF: R-03189-51135 As each SQL statement runs, the schema
    ** version is checked to ensure that the schema has not changed since the
    ** SQL statement was prepared.
    */
    sqlite3DbFree(db, p->zErrMsg);
    p->zErrMsg = sqlite3DbStrDup(db, "database schema has changed");
    /* If the schema-cookie from the database file matches the cookie
    ** stored with the in-memory representation of the schema, do
    ** not reload the schema from the database file.
    **
    ** If virtual-tables are in use, this is not just an optimization.
    ** Often, v-tables store their data in other SQLite tables, which

exec
/bin/zsh -lc "rg -n 'sqlite3RunVacuum|clearDatabasePage\\(|case OP_Transaction:|BEFORE or INSTEAD OF triggers|WAL_WRITE_LOCK' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c | head -45" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
22156:SQLITE_PRIVATE int sqlite3RunVacuum(char**, sqlite3*, int, sqlite3_value*);
67736:#define WAL_WRITE_LOCK         0
67787:** However, a WAL_WRITE_LOCK thread can move the value of nBackfill from
68498:  if( lockIdx==WAL_WRITE_LOCK ){
68834:  ** WAL_WRITE_LOCK byte, and may have also locked the WAL_CKPT_LOCK byte.
68839:  assert( WAL_ALL_BUT_WRITE==WAL_WRITE_LOCK+1 );
69120:  assert(   120 ==  WALINDEX_LOCK_OFFSET + WAL_WRITE_LOCK   );
69509:      rc = walLockExclusive(pWal, WAL_WRITE_LOCK, 1);
69516:    walUnlockExclusive(pWal, WAL_WRITE_LOCK, 1);
69882:        | (pWal->writeLock ? (E << WAL_WRITE_LOCK) : 0)
69912:      | (pWal->writeLock ? (E << WAL_WRITE_LOCK) : 0)
70143:      if( SQLITE_OK==(rc = walLockShared(pWal, WAL_WRITE_LOCK)) ){
70144:        walUnlockShared(pWal, WAL_WRITE_LOCK);
70150:       || SQLITE_OK==(rc = walLockExclusive(pWal, WAL_WRITE_LOCK, 1))
70172:          walUnlockExclusive(pWal, WAL_WRITE_LOCK, 1);
71160:  rc = walLockExclusive(pWal, WAL_WRITE_LOCK, 1);
71178:    walUnlockExclusive(pWal, WAL_WRITE_LOCK, 1);
71190:    walUnlockExclusive(pWal, WAL_WRITE_LOCK, 1);
71794:        rc = walBusyLock(pWal, xBusy2, pBusyArg, WAL_WRITE_LOCK, 1);
83344:static int clearDatabasePage(
83373:      rc = clearDatabasePage(pBt, get4byte(pCell), 1, pnChange);
83380:    rc = clearDatabasePage(pBt, get4byte(&pPage->aData[hdr+8]), 1, pnChange);
83426:    rc = clearDatabasePage(pBt, (Pgno)iTable, 0, pnChange);
88642:        case OP_Transaction: {
100577:case OP_Transaction: {
104635:  rc = sqlite3RunVacuum(&p->zErrMsg, db, pOp->p1,
140257:    /* Fire BEFORE or INSTEAD OF triggers */
161437:SQLITE_PRIVATE SQLITE_NOINLINE int sqlite3RunVacuum(

hook: PostToolUse
hook: PostToolUse
exec
/bin/zsh -lc "nl -ba crates/block-engine/src/store.rs | sed -n '743,759p;5774,5838p'; rg -n -a 'pane_scrollback' --glob '"'!*.sqlite3'"' --glob '"'!specs/**'"' --glob '"'!docs/**'"' --glob '"'!SECURITY.md'"' --glob '"'!*lock*'"' --glob '"'!*.snap'"' . | head -55" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
   743	        // Only now that the column is guaranteed to exist. Creating this index in the
   744	        // batch above would fail on an upgrade — the table is not recreated, so the
   745	        // column is not there yet, and `Store::open` would error before the ALTER ran.
   746	        conn.execute_batch("CREATE INDEX IF NOT EXISTS threads_resume ON threads(resume_id);")?;
   747	
   748	        // Backfill from the JSON the column was denormalised out of, so an upgrade
   749	        // can match existing Threads rather than starting duplicates for sessions
   750	        // that are already recorded.
   751	        conn.execute_batch(
   752	            "UPDATE threads
   753	                SET resume_id = json_extract(json, '$.resume_id')
   754	              WHERE resume_id IS NULL
   755	                AND json_extract(json, '$.resume_id') IS NOT NULL;",
   756	        )?;
   757	        Ok(())
   758	    }
   759	
  5774	                "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",
  5775	                params![name],
  5776	                |row| row.get::<_, i64>(0),
  5777	            )
  5778	            .unwrap()
  5779	            == 1
  5780	    }
  5781	
  5782	    /// Each annotation's index rows, grouped by annotation id rather than counted in
  5783	    /// total, so a doubled row and a missing one cannot cancel out.
  5784	    fn index_rows_by_annotation(path: &Path) -> BTreeMap<String, Vec<String>> {
  5785	        let conn = Connection::open(path).unwrap();
  5786	        let mut out: BTreeMap<String, Vec<String>> = BTreeMap::new();
  5787	        for (id, text) in conn
  5788	            .prepare("SELECT annotation_id, text FROM annotations_fts")
  5789	            .unwrap()
  5790	            .query_map([], |row| {
  5791	                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
  5792	            })
  5793	            .unwrap()
  5794	            .collect::<rusqlite::Result<Vec<_>>>()
  5795	            .unwrap()
  5796	        {
  5797	            out.entry(id).or_default().push(text);
  5798	        }
  5799	        out
  5800	    }
  5801	
  5802	    /// What the index must hold: each annotation once, with its own text.
  5803	    fn annotations_by_id(path: &Path) -> BTreeMap<String, Vec<String>> {
  5804	        Connection::open(path)
  5805	            .unwrap()
  5806	            .prepare("SELECT id, text FROM block_annotations")
  5807	            .unwrap()
  5808	            .query_map([], |row| {
  5809	                Ok((row.get::<_, String>(0)?, vec![row.get::<_, String>(1)?]))
  5810	            })
  5811	            .unwrap()
  5812	            .collect::<rusqlite::Result<BTreeMap<_, _>>>()
  5813	            .unwrap()
  5814	    }
  5815	
  5816	    fn the_named_sentence(path: &Path) -> String {
  5817	        format!(
  5818	            "Another connection is writing to this database ({}); nothing was changed. \
  5819	             Open it again when that finishes.",
  5820	            path.display()
  5821	        )
  5822	    }
  5823	
  5824	    #[test]
  5825	    fn a_workspace_opener_waits_for_a_migration_in_progress_and_then_finds_it_done() {
  5826	        let dir = tempfile::tempdir().unwrap();
  5827	        let path = schema_1_copy(dir.path());
  5828	
  5829	        // Another opener partway through bringing the file to schema 2.
  5830	        let migrating = holder(&path);
  5831	        migrating
  5832	            .execute_batch(
  5833	                "ALTER TABLE runs ADD COLUMN task_id TEXT;
  5834	                 ALTER TABLE runs ADD COLUMN spec_hash TEXT;
  5835	                 PRAGMA user_version = 2;",
  5836	            )
  5837	            .unwrap();
  5838	
./crates/tervin-app/src/commands.rs:12005:    /// `threads`, `audit`, `workspaces`, `pane_scrollback`, `saved_commands`,
./ui/src/surfaces/settings/settings.scrollback.dom.test.tsx:35:const PANE = "pane_scrollback";

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse Completed
exec
/bin/zsh -lc "python3 -B -c 'from pathlib import Path
import re, sqlite3

store = Path(\"crates/block-engine/src/store.rs\").read_text()
plan = Path(\"specs/055-restore-after-restart/plan.md\").read_text()
batch = re.search(r'\\''tx.execute_batch\\(\\s*r#\"(.*?)\"#,'\\'', store, re.S)[1]
new = re.search(r'\\''\\x60{3}sql\\n(CREATE TABLE IF NOT EXISTS pane_scrollback_sealed.*?)\\n\\x60{3}'\\'', plan, re.S)[1]
old_schema = re.search(r'\\''const OLD_SCHEMA: &str = r#\"(.*?)\"#;'\\'', store, re.S)[1]
old_write = re.search(r'\\''\"(INSERT OR REPLACE INTO pane_scrollback .*?VALUES \\(\\?1, \\?2, \\?3, \\?4, \\?5\\))\"'\\'', store, re.S)[1]
post_batch = re.search(r'\\''tx.execute_batch\\(\\s*\"(-- A Task.*?runs_task_spec_seq ON runs\\(task_id, spec_hash, seq\\);)\",'\\'', store, re.S)[1]
reindex = re.search(r'\\''conn.execute_batch\\(\\s*\"(DELETE FROM annotations_fts;.*?)\",'\\'', store, re.S)[1]

def migrate(conn, upgrade):
    conn.execute(\"PRAGMA foreign_keys = ON\")
    conn.execute(\"PRAGMA temp_store = MEMORY\")
    conn.executescript(\"BEGIN IMMEDIATE;\\n\" + batch + (new if upgrade else \"\"))
    if upgrade:
        conn.execute(\"DELETE FROM pane_scrollback\")
    for table, name in [(\"threads\", \"resume_id\"), (\"runs\", \"task_id\"), (\"runs\", \"spec_hash\")]:
        if name not in columns(conn, table):
            conn.execute(f\"ALTER TABLE {table} ADD COLUMN {name} TEXT\")
    conn.execute(\"CREATE INDEX IF NOT EXISTS threads_resume ON threads(resume_id)\")
    conn.execute(\"UPDATE threads SET resume_id = json_extract(json, '\\''"'$.resume_id'"'\\'') WHERE resume_id IS NULL AND json_extract(json, '\\''"'$.resume_id'"'\\'') IS NOT NULL\")
    for sql in (post_batch + reindex).split(\";\"):
        if sql.strip():
            conn.execute(sql)
    if conn.execute(\"PRAGMA user_version\").fetchone() "'!= (2,):
        conn.execute("PRAGMA user_version=2")
    conn.commit()

def columns(conn, obj):
    return [row[0] for row in conn.execute("SELECT name FROM pragma_table_info(?) ORDER BY cid", (obj,))]

def shape(conn):
    return {(kind, name): columns(conn, name)
            for kind, name in conn.execute("SELECT type,name FROM sqlite_master WHERE name NOT LIKE '"'\\''sqlite_%'\\''\")}

def refuse(conn, key):
    try:
        conn.execute(old_write, (key, \"2026-11-19\", \"/bin/zsh\", None, \"probe\"))
    except sqlite3.IntegrityError as e:
        assert \"this build cannot write it\" in str(e), e
        conn.rollback()
        return str(e)
    raise AssertionError(\"legacy write accepted\")

print(\"System SQLite\", sqlite3.sqlite_version)
uri = \"file:round2probe?mode=memory&cache=shared\"
legacy = sqlite3.connect(uri, uri=True)
migrate(legacy, False)
legacy.execute(old_write, (\"p\", \"2026-11-19\", \"/bin/zsh\", None, \"old\"))
legacy.commit()
new_conn = sqlite3.connect(uri, uri=True)
migrate(new_conn, True)
print(\"legacy rows after migration:\", new_conn.execute(\"SELECT count(*) FROM pane_scrollback\").fetchone())
print(\"pre-opened legacy exact statement:\", refuse(legacy, \"p\"))
legacy_later = sqlite3.connect(uri, uri=True)
migrate(legacy_later, False)
print(\"later legacy exact statement after old batch:\", refuse(legacy_later, \"p\"))
print(\"schema version after old batch:\", legacy_later.execute(\"PRAGMA user_version\").fetchone())
assert shape(new_conn) == shape(legacy_later)

fresh = sqlite3.connect(\":memory:\")
migrate(fresh, True)
adopted_sql = sqlite3.connect(\":memory:\")
adopted_sql.executescript(old_schema)
migrate(adopted_sql, True)
assert shape(fresh) == shape(adopted_sql)
print(\"shape matches fresh vs OLD_SCHEMA:\", len(shape(fresh)))
fixture = sqlite3.connect(\"file:crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3?mode=ro&immutable=1\", uri=True)
adopted_file = sqlite3.connect(\":memory:\")
fixture.backup(adopted_file)
print(\"ledger fixture old stamp:\", adopted_file.execute(\"PRAGMA user_version\").fetchone())
migrate(adopted_file, True)
assert shape(fresh) == shape(adopted_file)
print(\"shape matches fresh vs committed schema-1 fixture:\", len(shape(fresh)))
print(\"fresh and both adopted schemas refuse the exact statement:\", *(refuse(conn,\"p\") for conn in [fresh,adopted_sql,adopted_file]))'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-4ztaTMNZ' (errno=Operation not permitted)
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-4C677XEu' (errno=Operation not permitted)
System SQLite 3.54.0
legacy rows after migration: (0,)
pre-opened legacy exact statement: saved terminal output is sealed since spec 055; this build cannot write it
later legacy exact statement after old batch: saved terminal output is sealed since spec 055; this build cannot write it
schema version after old batch: (2,)
shape matches fresh vs OLD_SCHEMA: 57
ledger fixture old stamp: (1,)
shape matches fresh vs committed schema-1 fixture: 57
fresh and both adopted schemas refuse the exact statement: saved terminal output is sealed since spec 055; this build cannot write it saved terminal output is sealed since spec 055; this build cannot write it saved terminal output is sealed since spec 055; this build cannot write it

hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "sed -n '83344,83393p;161540,161702p' /Users/quintinbotes/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/libsqlite3-sys-0.38.2/sqlite3/sqlite3.c" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
static int clearDatabasePage(
  BtShared *pBt,           /* The BTree that contains the table */
  Pgno pgno,               /* Page number to clear */
  int freePageFlag,        /* Deallocate page if true */
  i64 *pnChange            /* Add number of Cells freed to this counter */
){
  MemPage *pPage;
  int rc;
  unsigned char *pCell;
  int i;
  int hdr;
  CellInfo info;

  assert( sqlite3_mutex_held(pBt->mutex) );
  if( pgno>btreePagecount(pBt) ){
    return SQLITE_CORRUPT_PGNO(pgno);
  }
  rc = getAndInitPage(pBt, pgno, &pPage, 0);
  if( rc ) return rc;
  if( (pBt->openFlags & BTREE_SINGLE)==0
   && sqlite3PagerPageRefcount(pPage->pDbPage) != (1 + (pgno==1))
  ){
    rc = SQLITE_CORRUPT_PAGE(pPage);
    goto cleardatabasepage_out;
  }
  hdr = pPage->hdrOffset;
  for(i=0; i<pPage->nCell; i++){
    pCell = findCell(pPage, i);
    if( !pPage->leaf ){
      rc = clearDatabasePage(pBt, get4byte(pCell), 1, pnChange);
      if( rc ) goto cleardatabasepage_out;
    }
    BTREE_CLEAR_CELL(rc, pPage, pCell, info);
    if( rc ) goto cleardatabasepage_out;
  }
  if( !pPage->leaf ){
    rc = clearDatabasePage(pBt, get4byte(&pPage->aData[hdr+8]), 1, pnChange);
    if( rc ) goto cleardatabasepage_out;
    if( pPage->intKey ) pnChange = 0;
  }
  if( pnChange ){
    testcase( !pPage->intKey );
    *pnChange += pPage->nCell;
  }
  if( freePageFlag ){
    freePage(pPage, &rc);
  }else if( (rc = sqlite3PagerWrite(pPage->pDbPage))==0 ){
    zeroPage(pPage, pPage->aData[hdr] | PTF_LEAF);
  }

    ** they are for the database being vacuumed, except that PAGER_CACHESPILL
    ** is always set. */
    pgflags = db->aDb[iDb].safety_level | (db->flags & PAGER_FLAGS_MASK);

    /* If the VACUUM INTO target file is a URI filename and if the
    ** "reserve=N" query parameter is present, reset the reserve to the
    ** amount specified, if the amount is within range */
    zFilename = sqlite3BtreeGetFilename(pTemp);
    if( ALWAYS(zFilename) ){
      int nNew = (int)sqlite3_uri_int64(zFilename, "reserve", nRes);
      if( nNew>=0 && nNew<=255 ) nRes = nNew;
    }
  }

  sqlite3BtreeSetCacheSize(pTemp, db->aDb[iDb].pSchema->cache_size);
  sqlite3BtreeSetSpillSize(pTemp, sqlite3BtreeSetSpillSize(pMain,0));
  sqlite3BtreeSetPagerFlags(pTemp, pgflags|PAGER_CACHESPILL);

  /* Begin a transaction and take an exclusive lock on the main database
  ** file. This is done before the sqlite3BtreeGetPageSize(pMain) call below,
  ** to ensure that we do not try to change the page-size on a WAL database.
  */
  rc = execSql(db, pzErrMsg, "BEGIN");
  if( rc!=SQLITE_OK ) goto end_of_vacuum;
  rc = sqlite3BtreeBeginTrans(pMain, pOut==0 ? 2 : 0, 0);
  if( rc!=SQLITE_OK ) goto end_of_vacuum;

  /* Do not attempt to change the page size for a WAL database */
  if( sqlite3PagerGetJournalMode(sqlite3BtreePager(pMain))
                                               ==PAGER_JOURNALMODE_WAL
   && pOut==0
  ){
    db->nextPagesize = 0;
  }

  if( sqlite3BtreeSetPageSize(pTemp, sqlite3BtreeGetPageSize(pMain), nRes, 0)
   || (!isMemDb && sqlite3BtreeSetPageSize(pTemp, db->nextPagesize, nRes, 0))
   || NEVER(db->mallocFailed)
  ){
    rc = SQLITE_NOMEM_BKPT;
    goto end_of_vacuum;
  }

#ifndef SQLITE_OMIT_AUTOVACUUM
  sqlite3BtreeSetAutoVacuum(pTemp, db->nextAutovac>=0 ? db->nextAutovac :
                                           sqlite3BtreeGetAutoVacuum(pMain));
#endif

  /* Query the schema of the main database. Create a mirror schema
  ** in the temporary database.
  */
  db->init.iDb = nDb; /* force new CREATE statements into vacuum_db */
  rc = execSqlF(db, pzErrMsg,
      "SELECT sql FROM \"%w\".sqlite_schema"
      " WHERE type='table'AND name<>'sqlite_sequence'"
      " AND coalesce(rootpage,1)>0",
      zDbMain
  );
  if( rc!=SQLITE_OK ) goto end_of_vacuum;
  rc = execSqlF(db, pzErrMsg,
      "SELECT sql FROM \"%w\".sqlite_schema"
      " WHERE type='index'",
      zDbMain
  );
  if( rc!=SQLITE_OK ) goto end_of_vacuum;
  db->init.iDb = 0;

  /* Loop through the tables in the main database. For each, do
  ** an "INSERT INTO vacuum_db.xxx SELECT * FROM main.xxx;" to copy
  ** the contents to the temporary database.
  */
  rc = execSqlF(db, pzErrMsg,
      "SELECT'INSERT INTO %s.'||quote(name)"
      "||' SELECT*FROM\"%w\".'||quote(name)"
      "FROM %s.sqlite_schema "
      "WHERE type='table'AND coalesce(rootpage,1)>0",
      zDbVacuum, zDbMain, zDbVacuum
  );
  assert( (db->mDbFlags & DBFLAG_Vacuum)!=0 );
  db->mDbFlags &= ~DBFLAG_Vacuum;
  if( rc!=SQLITE_OK ) goto end_of_vacuum;

  /* Copy the triggers, views, and virtual tables from the main database
  ** over to the temporary database.  None of these objects has any
  ** associated storage, so all we have to do is copy their entries
  ** from the schema table.
  */
  rc = execSqlF(db, pzErrMsg,
      "INSERT INTO %s.sqlite_schema"
      " SELECT*FROM \"%w\".sqlite_schema"
      " WHERE type IN('view','trigger')"
      " OR(type='table'AND rootpage=0)",
      zDbVacuum, zDbMain
  );
  if( rc ) goto end_of_vacuum;

  /* At this point, there is a write transaction open on both the
  ** vacuum database and the main database. Assuming no error occurs,
  ** both transactions are closed by this block - the main database
  ** transaction by sqlite3BtreeCopyFile() and the other by an explicit
  ** call to sqlite3BtreeCommit().
  */
  {
    u32 meta;
    int i;

    /* This array determines which meta meta values are preserved in the
    ** vacuum.  Even entries are the meta value number and odd entries
    ** are an increment to apply to the meta value after the vacuum.
    ** The increment is used to increase the schema cookie so that other
    ** connections to the same database will know to reread the schema.
    */
    static const unsigned char aCopy[] = {
       BTREE_SCHEMA_VERSION,     1,  /* Add one to the old schema cookie */
       BTREE_DEFAULT_CACHE_SIZE, 0,  /* Preserve the default page cache size */
       BTREE_TEXT_ENCODING,      0,  /* Preserve the text encoding */
       BTREE_USER_VERSION,       0,  /* Preserve the user version */
       BTREE_APPLICATION_ID,     0,  /* Preserve the application id */
    };

    assert( SQLITE_TXN_WRITE==sqlite3BtreeTxnState(pTemp) );
    assert( pOut!=0 || SQLITE_TXN_WRITE==sqlite3BtreeTxnState(pMain) );

    /* Copy Btree meta values */
    for(i=0; i<ArraySize(aCopy); i+=2){
      /* GetMeta() and UpdateMeta() cannot fail in this context because
      ** we already have page 1 loaded into cache and marked dirty. */
      sqlite3BtreeGetMeta(pMain, aCopy[i], &meta);
      rc = sqlite3BtreeUpdateMeta(pTemp, aCopy[i], meta+aCopy[i+1]);
      if( NEVER(rc!=SQLITE_OK) ) goto end_of_vacuum;
    }

    if( pOut==0 ){
      rc = sqlite3BtreeCopyFile(pMain, pTemp);
    }
    if( rc!=SQLITE_OK ) goto end_of_vacuum;
    rc = sqlite3BtreeCommit(pTemp);
    if( rc!=SQLITE_OK ) goto end_of_vacuum;
#ifndef SQLITE_OMIT_AUTOVACUUM
    if( pOut==0 ){
      sqlite3BtreeSetAutoVacuum(pMain, sqlite3BtreeGetAutoVacuum(pTemp));
    }
#endif
  }

  assert( rc==SQLITE_OK );
  if( pOut==0 ){
    nRes = sqlite3BtreeGetRequestedReserve(pTemp);
    rc = sqlite3BtreeSetPageSize(pMain, sqlite3BtreeGetPageSize(pTemp), nRes,1);
  }

end_of_vacuum:
  /* Restore the original value of db->flags */
  db->init.iDb = 0;
  db->mDbFlags = saved_mDbFlags;
  db->flags = saved_flags;
  db->nChange = saved_nChange;
  db->nTotalChange = saved_nTotalChange;
  db->mTrace = saved_mTrace;
  sqlite3BtreeSetPageSize(pMain, -1, 0, 1);

  /* Currently there is an SQL level transaction open on the vacuum
  ** database. No locks are held on any other files (since the main file

exec
/bin/zsh -lc "nl -ba ui/src/surfaces/settings/settings.scrollback.dom.test.tsx | sed -n '26,105p'; nl -ba ui/src/lib/session.ts | sed -n '50,78p'; rg -n 'sessionDeleted' ui/src" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
    26	
    27	import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
    28	import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
    29	import * as api from "../../lib/api";
    30	import { DEFAULT_APPEARANCE, appearanceFromStored, useWorkspace } from "../../lib/store";
    31	import { SettingsSurface } from "./SettingsSurface";
    32	import { SCROLLBACK_MAX, SCROLLBACK_MIN } from "./appearance";
    33	import { TerminalPane, paneObservability, searchScrollback } from "../../components/TerminalPane";
    34	
    35	const PANE = "pane_scrollback";
    36	const BACKEND_PANE = "backend_scrollback";
    37	
    38	/** A word no shell output would produce by itself, printed as the buffer's oldest row. */
    39	const NEEDLE = "quokka-scrollback";
    40	
    41	/**
    42	 * Rows fed after the slider drops: past the floor plus xterm's default 24-row grid
    43	 * (the buffer keeps `scrollback + rows`), with margin, so the marker must fall out —
    44	 * while staying far inside the default 10,000, so under the old bound it would stay.
    45	 */
    46	const OVERRUN = SCROLLBACK_MIN + 200;
    47	
    48	/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
    49	let feed: ((bytes: Uint8Array) => void) | null = null;
    50	
    51	/** Every record `setAppearance` tried to persist, in order. */
    52	let saved: [string, string][];
    53	
    54	beforeAll(() => {
    55	  // jsdom gaps rather than product behaviour, exactly as in `terminal-currentline.dom.test.tsx`.
    56	  Element.prototype.scrollIntoView = () => {};
    57	  const global = globalThis as unknown as Record<string, unknown>;
    58	  if (typeof global.ResizeObserver !== "function") {
    59	    global.ResizeObserver = class {
    60	      observe() {}
    61	      unobserve() {}
    62	      disconnect() {}
    63	    };
    64	  }
    65	  if (typeof global.matchMedia !== "function") {
    66	    global.matchMedia = (query: string) => ({
    67	      matches: false,
    68	      media: query,
    69	      onchange: null,
    70	      addListener: () => {},
    71	      removeListener: () => {},
    72	      addEventListener: () => {},
    73	      removeEventListener: () => {},
    74	      dispatchEvent: () => false,
    75	    });
    76	  }
    77	});
    78	
    79	beforeEach(() => {
    80	  feed = null;
    81	  saved = [];
    82	  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the buffer.
    83	  window.localStorage.setItem("tervin.renderer.force", "dom");
    84	
    85	  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    86	    saved.push([key, value]);
    87	  });
    88	  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
    89	  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
    90	  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
    91	  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
    92	  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
    93	  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    94	    feed = onOutput;
    95	    return {
    96	      pane_id: BACKEND_PANE,
    97	      shell: "zsh",
    98	      integration_installed: true,
    99	      integration_note: null,
   100	    } as Awaited<ReturnType<typeof api.ptySpawn>>;
   101	  });
   102	
   103	  useWorkspace.setState({
   104	    appearance: DEFAULT_APPEARANCE,
   105	    panes: {
    50	 */
    51	export type PaneOwner = "daemon" | "window";
    52	
    53	/**
    54	 * What Settings may say about reopening the last session, before one is reopened.
    55	 *
    56	 * This is the only sentence in the product that describes a restore *in advance*, and
    57	 * 09-daemon.md is explicit about what it may claim: the banner is not to be strengthened
    58	 * until stage 2 is observed working, and a mixed restore must distinguish its panes. So
    59	 * the daemon wording states the shape of the answer — some panes live, some replayed —
    60	 * and never a count, because how many of each there will be is not knowable now and is
    61	 * not one fact about the window when it happens.
    62	 *
    63	 * The window wording is unchanged from before any of this existed, word for word. A
    64	 * window that owns its pseudo-terminals loses them when it exits; that was true when it
    65	 * was the only case and it is exactly as true now, and rewording it would suggest
    66	 * something had changed for a user who has no daemon.
    67	 */
    68	export function restoreClaim(owner: PaneOwner | null): string {
    69	  const shape =
    70	    "Tabs, splits, each pane's directory and its recent output come back on launch.";
    71	  const storage =
    72	    "Recent output is held in the same local database as Blocks, ages out on the same " +
    73	    "retention window, and is deleted as soon as this is switched off.";
    74	  const processes =
    75	    owner === "daemon"
    76	      ? "A pane whose session the daemon still holds comes back running, under a line " +
    77	        "saying the session above it is live; a pane it cannot hand back starts a fresh " +
    78	        "shell below its old output, under the line saying nothing above is running. " +
ui/src/surfaces/settings/appearance.tsx:544:                t("settings.notice.sessionDeleted"),
ui/src/lib/strings.ts:1629:  "settings.notice.sessionDeleted":
ui/src/lib/strings.ts:2945:  "settings.notice.sessionDeleted",

hook: PostToolUse
hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse Completed
web search: 
web search: https://www.sqlite.org/c3ref/prepare.html
hook: PostToolUse
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse
hook: PreToolUse Completed
hook: PreToolUse Completed
hook: PreToolUse Completed
exec
/bin/zsh -lc "nl -ba ui/src/lib/strings.ts | sed -n '1624,1636p'; nl -ba specs/055-restore-after-restart/tasks.md | sed -n '44,51p'; nl -ba crates/block-engine/src/store.rs | sed -n '231,250p'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
  1624	    "The fallback record has been cleared. Panes opened from now on try WebGL again; the ones already open keep the renderer they attached.",
  1625	  "settings.notice.pasteHistoryEmptied":
  1626	    "Paste history has been emptied. Nothing further will be kept.",
  1627	  "settings.notice.rendererAutomatic":
  1628	    "Renderer choice returned to automatic, and any record of an earlier step down has been cleared.",
  1629	  "settings.notice.sessionDeleted":
  1630	    "Saved layout and terminal output have been deleted. New sessions will not be saved.",
  1631	  "settings.profile.loginShell": "your login shell",
  1632	  "settings.profile.needsName": "A terminal profile needs a name. It is what the picker shows.",
  1633	  "settings.profile.unreadable":
  1634	    "Tervin could not read your terminal profiles. The reason is in the notice rail; nothing here has been changed.",
  1635	  "settings.renderer.auto": "Automatic",
  1636	  "settings.renderer.auto.why": "WebGL, stepping down on its own if a run does not survive it.",
    44	Revised 2026-11-19 after round 1 (plan.md §4 to §6, findings S1 to S4 and K1 to K6). Round 1's mint-on-missing, key deletion, key id in `kv`, schema 3 with its step, `secure_delete` and checkpoint are gone from these tasks.
    45	
    46	- [ ] T011 [US3] [BLOCKED: Keychain review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-keychain-round2.txt`; the coordinating session runs it] `crates/tervin-app/src/scrollback_seal.rs` (plan.md §4.1 to §4.3): one `Mutex<SealState>` per run (Unknown, Ready, Unavailable) shared by loads and saves; one item, service `dev.tervin.app.scrollback`, account `restore-key`, in the login keychain named by `kSecUseKeychain` on the add and `kSecMatchSearchList` on the read; a mint only when not found and `any_sealed_scrollback()` is false, by `SecItemAdd`, with `errSecDuplicateItem` read once more; every other outcome Unavailable for the run, with `SecCopyErrorMessageString`'s words, and nothing deleted; AES-256-GCM through `ring` with plan.md §4.3's associated data; the raw key buffer cleared with `zeroize`; the UTF-8 tail trim moved here from the store; `save_scrollback` (`commands.rs:8112-8136`) seals after its password-prompt refusal. `objc2-security` (features `SecBase`, `SecItem`, `SecKeychain`), `ring` and `zeroize` made direct dependencies and `cargo deny check` run; the module named in `docs/ARCHITECTURE.md` (`docs.cratemap.test.ts`). Tests first, against a throwaway file keychain made with `/usr/bin/security create-keychain` and opened with `SecKeychain::open`: `the_restore_copy_of_a_screen_is_in_neither_the_database_nor_its_wal_in_plaintext` (a marker handed to `save_scrollback`, no command run, loaded back, then the file and its `-wal` read as bytes with the connection open), `a_row_moved_to_another_pane_does_not_open`, `a_row_saved_for_one_program_does_not_open_for_another_whose_bytes_concatenate_the_same`, `a_key_that_is_not_found_while_rows_exist_keeps_them_and_saves_nothing_this_run`, `a_refused_key_keeps_the_rows_and_saves_nothing_this_run`, `two_first_saves_mint_one_key`, `a_second_process_minting_at_once_reads_the_first_ones_key`, `switching_restore_off_deletes_the_rows_and_keeps_the_key`, and the tail trim's UTF-8 assertion moved from `block-engine`.
    47	- [ ] T012 [US3] [BLOCKED: schema review round 2 GO, brief `docs/superpowers/plans/2026-11-19-055-review-brief-sqlite-schema-round2.txt`; the coordinating session runs it] plan.md §5: in `Store::migrate`'s batch, `pane_scrollback_sealed`, its `saved_at` index and the trigger `pane_scrollback_retired`; after the batch, in the same transaction, `DELETE FROM pane_scrollback` on every open; `SCHEMA_VERSION` stays 2 and `UPGRADES` stays empty. The sealed store API (`save_sealed_scrollback`, `load_sealed_scrollback` with the program filter, `any_sealed_scrollback`, `retain_sealed_scrollback`, `prune_sealed_scrollback`); the plaintext save, load, retain and prune removed; `state.rs:1202-1206` prunes the sealed table. In the same commit: the store's scrollback tests (`store.rs:6078-`), `crates/tervin-app/tests/scrollback_isolation.rs` and `secure_input_capture.rs` moved to the sealed API. Tests first, on real files: `an_older_build_cannot_write_plaintext_into_a_file_this_build_has_opened` (a second connection opened before this build's open runs the old `INSERT OR REPLACE` after it, and fails), `output_an_earlier_build_saved_in_plaintext_is_deleted_on_open`, `a_fresh_file_and_an_adopted_one_both_refuse_the_old_insert`; `the_schema_an_adopted_database_ends_up_with_is_the_one_a_fresh_database_gets` still passes unchanged.
    48	- [ ] T013 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] In T011's commit (plan.md §4.6): `SECURITY.md:768-782`, the `keychain` row in `crates/tervin-app/src/macos.rs:448-456`, `docs/AGENTS.md:267-268` and `restoreClaim`'s storage sentence (`ui/src/lib/session.ts:71-73`) say what is then true, scoped to the restore copy, including that output saved before the seal was deleted as rows and its bytes can remain until reused or `VACUUM`.
    49	- [ ] T020 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] The output key (plan.md §6, FR-013): `SavedPane.outputKey`, written by `buildSnapshot` as `restoreKey ?? id`, read by `parseSnapshot` as a nonempty string, inherited by `planRestore`, saved under and retained by `saveSession`; a key two panes would share kept by the first; `outputKey` classified `dropped` in `COMMITTED_PANE_FIELDS`. Tests first: `a_restored_pane_saves_under_the_key_its_output_came_from` and `a_key_two_panes_would_share_is_kept_by_the_first` in `ui/src/lib/session.test.ts`; `a_run_that_could_not_seal_leaves_the_next_launch_its_saved_output` in `ui/src/components/terminal-restore-copy.dom.test.tsx`; `outputKey` added to the fixtures of `every_saved_pane_field_is_classified_for_a_committed_file` and `every_forbidden_field_is_named_even_when_its_value_would_not_parse` in `ui/src/lib/layouts.test.ts`. Window only, and it may land before T011: until the seal, it only changes which key a plaintext row is saved under.
    50	- [ ] T021 [US3] [BLOCKED: Keychain review round 2 GO, brief as T011; the coordinating session runs it] Settings' restore row (`ui/src/surfaces/settings/appearance.tsx`): while the key is unavailable this run, the refusal sentence from `scrollback_save` or `scrollback_load`; with restore off, the sentence that the key stays in the login keychain and how to delete it; the sentence about output saved before the seal; and which Threads are resumed (plan.md §7.4). Dom tests in `ui/src/surfaces/settings/settings.scrollback.dom.test.tsx`, each sentence asserted word for word.
    51	
   231	            Ok(ADOPTED_VERSION)
   232	        } else {
   233	            Ok(SCHEMA_VERSION)
   234	        }
   235	    }
   236	
   237	    /// Whether anything has ever created a table in this database.
   238	    ///
   239	    /// `sqlite_%` is SQLite's own reserved prefix — `sqlite_sequence`, `sqlite_stat1` —
   240	    /// and those appear without this crate having created anything, so a file holding
   241	    /// only those is still an empty one.
   242	    fn holds_a_table(conn: &Connection) -> Result<bool> {
   243	        let tables: i64 = conn.query_row(
   244	            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
   245	            [],
   246	            |row| row.get(0),
   247	        )?;
   248	        Ok(tables > 0)
   249	    }
   250	

exec
/bin/zsh -lc "rg -n --text 'ENABLE_TRIGGER|recursive_triggers|SQLITE_DBCONFIG|pragma_update|DELETE FROM pane_scrollback|INSERT OR REPLACE INTO pane_scrollback' crates/block-engine/src/store.rs crates/tervin-app/src --glob '*.rs' | head -45" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
crates/block-engine/src/store.rs:254:        conn.pragma_update(None, "journal_mode", "WAL")?;
crates/block-engine/src/store.rs:255:        conn.pragma_update(None, "synchronous", "NORMAL")?;
crates/block-engine/src/store.rs:256:        conn.pragma_update(None, "foreign_keys", "ON")?;
crates/block-engine/src/store.rs:631:            tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
crates/block-engine/src/store.rs:2285:            "INSERT OR REPLACE INTO pane_scrollback (pane_key, saved_at, program, cwd, body)
crates/block-engine/src/store.rs:2326:            return Ok(conn.execute("DELETE FROM pane_scrollback", [])?);
crates/block-engine/src/store.rs:2338:        let sql = format!("DELETE FROM pane_scrollback WHERE pane_key NOT IN ({placeholders})");
crates/block-engine/src/store.rs:2351:            "DELETE FROM pane_scrollback WHERE saved_at < ?1",
crates/block-engine/src/store.rs:5269:            .pragma_update(None, "user_version", version)
crates/block-engine/src/store.rs:5867:            .pragma_update(None, "user_version", SCHEMA_VERSION + 1)

hook: PostToolUse
hook: PostToolUse
exec
/bin/zsh -lc 'git --no-optional-locks diff --quiet && git --no-optional-locks diff --cached --quiet && git --no-optional-locks status --porcelain' in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 0ms:
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-QulTxJh1' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-jop1jAXZ' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-W3T70Huo' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-ksXV8rI6' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-QHJv4Sse' (errno=Operation not permitted)
git: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
git: error: couldn't create cache file '/tmp/xcrun_db-c68ZPdKX' (errno=Operation not permitted)

hook: PostToolUse
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PostToolUse Completed
hook: PreToolUse
hook: PreToolUse Completed
exec
/bin/zsh -lc "python3 -B -c 'from pathlib import Path
import re, sqlite3

store = Path(\"crates/block-engine/src/store.rs\").read_text()
plan = Path(\"specs/055-restore-after-restart/plan.md\").read_text()
batch = re.search(r'\\''tx.execute_batch\\(\\s*r#\"(.*?)\"#,'\\'', store, re.S)[1]
new = re.search(r'\\''\\x60{3}sql\\n(CREATE TABLE IF NOT EXISTS pane_scrollback_sealed.*?)\\n\\x60{3}'\\'', plan, re.S)[1]
old_schema = re.search(r'\\''const OLD_SCHEMA: &str = r#\"(.*?)\"#;'\\'', store, re.S)[1]
old_write = re.search(r'\\''\"(INSERT OR REPLACE INTO pane_scrollback .*?VALUES \\(\\?1, \\?2, \\?3, \\?4, \\?5\\))\"'\\'', store, re.S)[1]
post_batch = re.search(r'\\''tx.execute_batch\\(\\s*\"(-- A Task.*?runs_task_spec_seq ON runs\\(task_id, spec_hash, seq\\);)\",'\\'', store, re.S)[1]
reindex = re.search(r'\\''conn.execute_batch\\(\\s*\"(DELETE FROM annotations_fts;.*?)\",'\\'', store, re.S)[1]

def migrate(conn, upgrade):
    conn.execute(\"PRAGMA foreign_keys = ON\")
    conn.execute(\"PRAGMA temp_store = MEMORY\")
    conn.executescript(\"BEGIN IMMEDIATE;\\n\" + batch + (new if upgrade else \"\"))
    if upgrade:
        conn.execute(\"DELETE FROM pane_scrollback\")
    for table, name in [(\"threads\", \"resume_id\"), (\"runs\", \"task_id\"), (\"runs\", \"spec_hash\")]:
        if name not in columns(conn, table):
            conn.execute(f\"ALTER TABLE {table} ADD COLUMN {name} TEXT\")
    conn.execute(\"CREATE INDEX IF NOT EXISTS threads_resume ON threads(resume_id)\")
    conn.execute(\"UPDATE threads SET resume_id = json_extract(json, '\\''"'$.resume_id'"'\\'') WHERE resume_id IS NULL AND json_extract(json, '\\''"'$.resume_id'"'\\'') IS NOT NULL\")
    for sql in (post_batch + reindex).split(\";\"):
        if sql.strip():
            conn.execute(sql)
    if conn.execute(\"PRAGMA user_version\").fetchone() "'!= (2,):
        conn.execute("PRAGMA user_version=2")
    conn.commit()

def columns(conn, obj):
    return [row[0] for row in conn.execute("SELECT name FROM pragma_table_info(?) ORDER BY cid", (obj,))]

def shape(conn):
    return {(kind, name): columns(conn, name)
            for kind, name in conn.execute("SELECT type,name FROM sqlite_master WHERE name NOT LIKE '"'\\''sqlite_%'\\''\")}

def refuse(conn, key):
    try:
        conn.execute(old_write, (key, \"2026-11-19\", \"/bin/zsh\", None, \"probe\"))
    except sqlite3.IntegrityError as e:
        assert \"this build cannot write it\" in str(e), e
        conn.rollback()
        return str(e)
    raise AssertionError(\"legacy write accepted\")

print(\"System SQLite\", sqlite3.sqlite_version)
uri = \"file:round2probe?mode=memory&cache=shared\"
legacy = sqlite3.connect(uri, uri=True)
migrate(legacy, False)
legacy.execute(old_write, (\"p\", \"2026-11-19\", \"/bin/zsh\", None, \"old\"))
legacy.commit()
new_conn = sqlite3.connect(uri, uri=True)
migrate(new_conn, True)
print(\"legacy rows after migration:\", new_conn.execute(\"SELECT count(*) FROM pane_scrollback\").fetchone())
print(\"pre-opened legacy exact statement:\", refuse(legacy, \"p\"))
legacy_later = sqlite3.connect(uri, uri=True)
migrate(legacy_later, False)
print(\"later legacy exact statement after old batch:\", refuse(legacy_later, \"p\"))
print(\"schema version after old batch:\", legacy_later.execute(\"PRAGMA user_version\").fetchone())
assert shape(new_conn) == shape(legacy_later)

fresh = sqlite3.connect(\":memory:\")
migrate(fresh, True)
adopted_sql = sqlite3.connect(\":memory:\")
adopted_sql.executescript(old_schema)
migrate(adopted_sql, True)
assert shape(fresh) == shape(adopted_sql)
print(\"shape matches fresh vs OLD_SCHEMA:\", len(shape(fresh)))
fixture = sqlite3.connect(\"file:crates/block-engine/tests/fixtures/ledger-schema-1.sqlite3?mode=ro&immutable=1\", uri=True)
adopted_file = sqlite3.connect(\":memory:\")
fixture.backup(adopted_file)
print(\"ledger fixture old stamp:\", adopted_file.execute(\"PRAGMA user_version\").fetchone())
migrate(adopted_file, True)
assert shape(fresh) == shape(adopted_file)
print(\"shape matches fresh vs committed schema-1 fixture:\", len(shape(fresh)))
print(\"fresh and both adopted schemas refuse the exact statement:\", *(refuse(conn,\"p\") for conn in [fresh,adopted_sql,adopted_file]))
new_conn.execute(\"INSERT INTO pane_scrollback_sealed VALUES (?, ?, ?, ?, ?, ?)\", (\"p\", \"2026-11-19\", \"/bin/zsh\", None, bytes(12), bytes(32)))
new_conn.commit()
print(\"old retain([]) rows cleared:\", legacy_later.execute(\"DELETE FROM pane_scrollback\").rowcount)
legacy_later.commit()
print(\"sealed keys after old clear:\", new_conn.execute(\"SELECT pane_key FROM pane_scrollback_sealed\").fetchall())
print(\"VM ops for the every-open delete:\", [op[1] for op in new_conn.execute(\"EXPLAIN DELETE FROM pane_scrollback\")])
'" in /Users/quintinbotes/Projects/tervin-restore
 succeeded in 19ms:
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-J5qFkeku' (errno=Operation not permitted)
python3: warning: confstr() failed with code 5: couldn't get path of DARWIN_USER_TEMP_DIR; using /tmp instead
python3: error: couldn't create cache file '/tmp/xcrun_db-XxW0Geg3' (errno=Operation not permitted)
System SQLite 3.54.0
legacy rows after migration: (0,)
pre-opened legacy exact statement: saved terminal output is sealed since spec 055; this build cannot write it
later legacy exact statement after old batch: saved terminal output is sealed since spec 055; this build cannot write it
schema version after old batch: (2,)
shape matches fresh vs OLD_SCHEMA: 57
ledger fixture old stamp: (1,)
shape matches fresh vs committed schema-1 fixture: 57
fresh and both adopted schemas refuse the exact statement: saved terminal output is sealed since spec 055; this build cannot write it saved terminal output is sealed since spec 055; this build cannot write it saved terminal output is sealed since spec 055; this build cannot write it
old retain([]) rows cleared: 0
sealed keys after old clear: [('p',)]
VM ops for the every-open delete: ['Init', 'Clear', 'Clear', 'Clear', 'Halt', 'Transaction', 'TableLock', 'Goto']

hook: PostToolUse
hook: PostToolUse Completed
codex
The schema-2 migration is sound. All four round 1 findings are **CLOSED**. Two promises still exceed what the revised design delivers and block starting code.

I reviewed `spec-055-restore-after-restart` at `16ba679f` and changed no files. In-memory SQLite probes using the proposed SQL confirmed the legacy insert refusal, the schema shape, and the effect of the legacy clear. I checked file-backed WAL behavior against SQLite’s bundled source and documentation. The planned file-backed tests remain unrun.

## Round 1 findings

| Finding | Status | Reason |
|---|---|---|
| S1 | **CLOSED** | FR-007 limits the migration to deleting rows. Plaintext freed before upgrade can remain on the freelist within that scope. |
| S2 | **CLOSED** | A successful 055 open runs the delete on every open. An already stamped schema-2 file gets no new stamp or ordered step. Legacy WAL residue is outside the migration guarantee. |
| S3 | **CLOSED** | The persistent insert trigger and the delete commit together. The legacy `INSERT OR REPLACE` is refused after commit, including on an already-open connection. |
| S4 | **CLOSED** | The spec drops the per-pane deletion explanation. A pane given a new shell can use the existing no-output line, and Settings carries the general explanation. |

[Round 1 answers](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/plan.md:24) · [FR-007](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:159)

## New blocking findings

1. **P2 — `VACUUM` with Tervin closed can leave the old plaintext in the WAL.** Start with a schema-2 WAL workspace. The pre-055 window commits a distinctive plaintext row for `p` into the WAL. Before a checkpoint, a separate read-only SQLite client runs `BEGIN` and reads that row, keeping its snapshot open. Then 055 `tervin mcp` opens the file and commits the trigger and delete. Close both Tervin processes and run `VACUUM` from another SQLite connection. The rebuild can succeed while the reader pins the old WAL frame. The reader can still select the old body, and the frame carrying it remains in `-wal`. The stronger promise is the sentence in *Not claimed* ending “`VACUUM` on the file with Tervin closed removes them.” It expressly includes WAL copies. [Spec](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:189) · [SQLite WAL concurrency and checkpointing](https://www.sqlite.org/wal.html#concurrency) · [SQLite transactions](https://www.sqlite.org/lang_transaction.html)

2. **P2 — The advertised off/on reset can leave sealed rows in place.** Open an upgraded workspace in the 055 window with a recent sealed row `p`, a layout that references it, and a missing Keychain item. After the load refuses, switch Restore off and back on before the 1.2-second save debounce fires, with no intervening flush. The off callback is canceled, so `DELETE FROM pane_scrollback_sealed` never runs. The next save runs with Restore on and retains `p`. The next 055 launch still finds a sealed row and refuses to mint a key. Even while Restore stays off, the off branch discards a failed clear and Settings claims deletion before it receives any result. There is a downgrade case too. If a pre-055 window opens that file and saves with Restore off, its `DELETE FROM pane_scrollback` succeeds with zero rows affected and leaves `p` sealed on disk. [Seal and reset](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/plan.md:127) · [Save debounce](/Users/quintinbotes/Projects/tervin-restore/ui/src/App.tsx:942) · [Off branch](/Users/quintinbotes/Projects/tervin-restore/ui/src/lib/store.ts:5436) · [Settings notice](/Users/quintinbotes/Projects/tervin-restore/ui/src/lib/strings.ts:1629) · [Legacy clear](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:2323)

## Schema and caller checks

- **Trigger and legacy reopen.** Both legacy connections refuse the exact `INSERT OR REPLACE` with `SQLITE_CONSTRAINT_TRIGGER`. SQLite checks the schema cookie and reprepares stale statements. A legacy writer that gets the lock first finishes before the migration’s delete. A reader holding a pre-migration WAL snapshot cannot promote it to a writer after the migration commits. Legacy retain and prune use `DELETE`, and there is no `UPDATE` or other production path that writes a body into the table. The old migration batch preserves the new table, index and trigger. Keeping schema 2 is sufficient for this migration. [Legacy write](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:2283) · [SQLite trigger errors](https://www.sqlite.org/lang_createtrigger.html#the_raise_function) · [Statement recompilation](https://www.sqlite.org/c3ref/prepare.html) · [Stale WAL snapshots](https://www.sqlite.org/rescode.html#busy_snapshot)
- **Concurrent opens.** The window and `tervin mcp` serialize at `BEGIN IMMEDIATE`. An opener waiting beyond the configured five-second timeout fails to acquire the migration lock and makes no partial migration changes. A later successful open runs the delete again. **P3:** the empty-table delete changes zero rows but can still dirty pages through SQLite’s `Clear` operation. “Does nothing” is accurate for rows only. [Migration and timeout](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:251) · [MCP open](/Users/quintinbotes/Projects/tervin-restore/crates/tervin-app/src/mcp_server.rs:649)
- **Adoption and callers.** The shape comparison includes triggers by name. The fresh file, the test’s `OLD_SCHEMA` input, and an in-memory copy of the committed schema-1 fixture converged to the same shape. The ordered-step assertion stays vacuous because `UPGRADES` is empty. The save, load and retain commands and startup prune account for all production access to `pane_scrollback`. T012 identifies the store and app tests that need conversion. **P3:** scope AS6’s “each says only that it is a new shell” to panes that receive a new shell. A live daemon handback keeps its existing wording. [Shape test](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5353) · [Upgrade assertion](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5559) · [T012](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/tasks.md:47) · [Mixed restore](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:137)

**NO-GO.** The smallest revision is to keep §5’s SQL and narrow the promises in the spec, plan, Settings and security copy. Remove the `VACUUM` removal guarantee. Describe switch-off as attempting a clear on saves while Restore stays off, with each successful clear deleting the sealed rows present at that moment. Remove off/on as a guaranteed key reset and state that pre-055 builds clear only the legacy table.
hook: Stop
hook: Stop
hook: Stop Completed
hook: Stop Completed
tokens used
117,932
The schema-2 migration is sound. All four round 1 findings are **CLOSED**. Two promises still exceed what the revised design delivers and block starting code.

I reviewed `spec-055-restore-after-restart` at `16ba679f` and changed no files. In-memory SQLite probes using the proposed SQL confirmed the legacy insert refusal, the schema shape, and the effect of the legacy clear. I checked file-backed WAL behavior against SQLite’s bundled source and documentation. The planned file-backed tests remain unrun.

## Round 1 findings

| Finding | Status | Reason |
|---|---|---|
| S1 | **CLOSED** | FR-007 limits the migration to deleting rows. Plaintext freed before upgrade can remain on the freelist within that scope. |
| S2 | **CLOSED** | A successful 055 open runs the delete on every open. An already stamped schema-2 file gets no new stamp or ordered step. Legacy WAL residue is outside the migration guarantee. |
| S3 | **CLOSED** | The persistent insert trigger and the delete commit together. The legacy `INSERT OR REPLACE` is refused after commit, including on an already-open connection. |
| S4 | **CLOSED** | The spec drops the per-pane deletion explanation. A pane given a new shell can use the existing no-output line, and Settings carries the general explanation. |

[Round 1 answers](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/plan.md:24) · [FR-007](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:159)

## New blocking findings

1. **P2 — `VACUUM` with Tervin closed can leave the old plaintext in the WAL.** Start with a schema-2 WAL workspace. The pre-055 window commits a distinctive plaintext row for `p` into the WAL. Before a checkpoint, a separate read-only SQLite client runs `BEGIN` and reads that row, keeping its snapshot open. Then 055 `tervin mcp` opens the file and commits the trigger and delete. Close both Tervin processes and run `VACUUM` from another SQLite connection. The rebuild can succeed while the reader pins the old WAL frame. The reader can still select the old body, and the frame carrying it remains in `-wal`. The stronger promise is the sentence in *Not claimed* ending “`VACUUM` on the file with Tervin closed removes them.” It expressly includes WAL copies. [Spec](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:189) · [SQLite WAL concurrency and checkpointing](https://www.sqlite.org/wal.html#concurrency) · [SQLite transactions](https://www.sqlite.org/lang_transaction.html)

2. **P2 — The advertised off/on reset can leave sealed rows in place.** Open an upgraded workspace in the 055 window with a recent sealed row `p`, a layout that references it, and a missing Keychain item. After the load refuses, switch Restore off and back on before the 1.2-second save debounce fires, with no intervening flush. The off callback is canceled, so `DELETE FROM pane_scrollback_sealed` never runs. The next save runs with Restore on and retains `p`. The next 055 launch still finds a sealed row and refuses to mint a key. Even while Restore stays off, the off branch discards a failed clear and Settings claims deletion before it receives any result. There is a downgrade case too. If a pre-055 window opens that file and saves with Restore off, its `DELETE FROM pane_scrollback` succeeds with zero rows affected and leaves `p` sealed on disk. [Seal and reset](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/plan.md:127) · [Save debounce](/Users/quintinbotes/Projects/tervin-restore/ui/src/App.tsx:942) · [Off branch](/Users/quintinbotes/Projects/tervin-restore/ui/src/lib/store.ts:5436) · [Settings notice](/Users/quintinbotes/Projects/tervin-restore/ui/src/lib/strings.ts:1629) · [Legacy clear](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:2323)

## Schema and caller checks

- **Trigger and legacy reopen.** Both legacy connections refuse the exact `INSERT OR REPLACE` with `SQLITE_CONSTRAINT_TRIGGER`. SQLite checks the schema cookie and reprepares stale statements. A legacy writer that gets the lock first finishes before the migration’s delete. A reader holding a pre-migration WAL snapshot cannot promote it to a writer after the migration commits. Legacy retain and prune use `DELETE`, and there is no `UPDATE` or other production path that writes a body into the table. The old migration batch preserves the new table, index and trigger. Keeping schema 2 is sufficient for this migration. [Legacy write](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:2283) · [SQLite trigger errors](https://www.sqlite.org/lang_createtrigger.html#the_raise_function) · [Statement recompilation](https://www.sqlite.org/c3ref/prepare.html) · [Stale WAL snapshots](https://www.sqlite.org/rescode.html#busy_snapshot)
- **Concurrent opens.** The window and `tervin mcp` serialize at `BEGIN IMMEDIATE`. An opener waiting beyond the configured five-second timeout fails to acquire the migration lock and makes no partial migration changes. A later successful open runs the delete again. **P3:** the empty-table delete changes zero rows but can still dirty pages through SQLite’s `Clear` operation. “Does nothing” is accurate for rows only. [Migration and timeout](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:251) · [MCP open](/Users/quintinbotes/Projects/tervin-restore/crates/tervin-app/src/mcp_server.rs:649)
- **Adoption and callers.** The shape comparison includes triggers by name. The fresh file, the test’s `OLD_SCHEMA` input, and an in-memory copy of the committed schema-1 fixture converged to the same shape. The ordered-step assertion stays vacuous because `UPGRADES` is empty. The save, load and retain commands and startup prune account for all production access to `pane_scrollback`. T012 identifies the store and app tests that need conversion. **P3:** scope AS6’s “each says only that it is a new shell” to panes that receive a new shell. A live daemon handback keeps its existing wording. [Shape test](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5353) · [Upgrade assertion](/Users/quintinbotes/Projects/tervin-restore/crates/block-engine/src/store.rs:5559) · [T012](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/tasks.md:47) · [Mixed restore](/Users/quintinbotes/Projects/tervin-restore/specs/055-restore-after-restart/spec.md:137)

**NO-GO.** The smallest revision is to keep §5’s SQL and narrow the promises in the spec, plan, Settings and security copy. Remove the `VACUUM` removal guarantee. Describe switch-off as attempting a clear on saves while Restore stays off, with each successful clear deleting the sealed rows present at that moment. Remove off/on as a guaranteed key reset and state that pre-055 builds clear only the legacy table.
