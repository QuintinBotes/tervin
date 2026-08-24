# Handoff

Written for whoever picks this up next. It assumes you have read `README.md` and
`docs/COMPETITIVE-SPEC.md` and skips anything they already say.

Two things this document is for: telling you what is true right now, and stopping
you rediscovering things that cost hours. Where something was verified against a
real binary or a real run, it says so. Treat anything not marked as verified as a
claim you should check.

---

## Where the repository is

You are on **`v1`**, well ahead of `main` and of `v0.1.0`, which is still the only
tag: what is in this tree is what a build from source has and a downloaded one does
not. `CHANGELOG.md` is grouped by area and says which side of that line each entry
falls on. Nothing on this branch has been pushed and no pull request exists — that
was deliberate and remains the default.

The work is a roadmap of specs in `docs/v1/ORDER.json`, run in the order that file
gives rather than by filename — `22-token-baseline.md` ran 2nd, `20-design-pass.md`
ran 21st. **How far down that list the work has got is not written here.** A fraction
was, once; it was true on the afternoon somebody typed it, went six commits stale
without anyone touching the line, and read as current the whole time. `ORDER.json` is
the list, `git log` is the record of what has landed against it, and `CHANGELOG.md`
files the user-visible half of the same work. Ask those rather than a sentence.

**The last two entries in `ORDER.json` are `docs/v1/specs/33-docs-sweep.md` and
`docs/v1/specs/34-security-review.md`**, the owner's standing docs-and-security finish,
and they are last on purpose: both re-read the tree everything before them built, so
each is worth running after that work rather than beside it. Whether either has run is
the same question as the paragraph above — ask `git log`, not this sentence — and a
docs sweep and a security review are the two entries that come round again rather than
staying ticked. Everything ahead of them in that file has run, and none of that tail
came from the original plan.
`docs/v1/specs/28-thread-truth.md` and
`docs/v1/specs/29-explorer-and-notifications.md` were written on 2026-08-18 from the
owner running the built app: four defects in what the agent surfaces claim — a Plan
surface that could not fill, a handoff that vanished, a reasoning toggle that did
nothing, the chrome swatches in Settings — then the file explorer sidebar and the
Notification Center rows that read *Partly*. `docs/v1/specs/30-reach.md`,
`docs/v1/specs/31-power-terminal.md` and `docs/v1/specs/32-automation.md` followed on
2026-08-19 from the competitive review's own priority list
(`docs/v1/research/competitive-review.md` §3): the updater and distribution, tmux
control mode and progress and keybinding depth, then the external control surface and
the rest. `docs/v1/specs/35-zellij.md` was written last and runs *before* the two that
are left rather than after them — its number is an identifier, not a position, which
is the same trap `22-token-baseline.md` sets at the other end of the file.

Written last, on 2026-08-22, and running before all of them:
`docs/v1/specs/36-project-root.md`, `docs/v1/specs/37-agent-surface-truth.md`,
`docs/v1/specs/38-feels-native.md` and `docs/v1/specs/39-say-what-it-does.md` — sixteen
findings from the first session in which a person actually used the built application,
against a suite that was green throughout. The one that decides their order: four
surfaces disagreed about which project the window was in, and the surface that decides
where an agent writes was the wrong one, so a Thread edited the real repository while
its owner believed they were pointed at a scratch one. The rest are controls that
cannot act, resizing that does not track the pointer, and words that assume the reader
wrote the code.

**All four have run**, and — following the paragraph above rather than contradicting it —
`git log` is the record, not this sentence. Two things from that work are worth carrying
here because they cost time twice and will again:

- **A prediction anchor that names the wrong file stays quiet instead of going red.**
  `spec-evidence.ts` records, per specification, the file whose presence means the code
  landed, and for an unrun one that file is a *prediction* — so the commit that builds it
  reddens the "not built" placeholder. It only works if the prediction is right. Spec 36
  predicted a project-root module under the UI library; the work put the answer in Rust,
  the predicted file never appeared, and the tree went on claiming the specification had
  not run for four days after it had. Spec 39 predicted a handoff-format document, and
  the decision it asked for went the other way, so there is no such file and there should
  not be. Both anchors now name what was built. **When a specification lands, check its
  anchor as well as its exit criteria** — neither of those failures could show itself,
  which is the one thing a falsifiable placeholder was supposed to guarantee.
- **Two findings were answered by looking rather than by building**, and both
  specifications said to look first. Claude Code cannot send reasoning text — observed on
  a live stream, not read off the adapter — so the control that offered to show it is
  gone for that runtime and the capability says why. And the "auto enable newly
  discovered agent profiles" setting does not exist; the panel already discovers, lists,
  and adopts only on a press.

`docs/v1/` stays in the repository whether an entry has run or not: a specification is
the argument for the code that came out of it, and the arguments are what a reader
needs when deciding whether a constraint is still worth keeping.
`docs/v1/RESUME.md` is the mid-run note the harness kept, and it is deliberately kept
only for the parts that do not age — how the harness is driven, the traps, the
decisions taken. Read this file first, which is the one that carries current state.

How large the suite is lives in [`test-counts.json`](test-counts.json), generated
from a real run by `scripts/test-counts.mjs` and checked by CI as a floor. Typed into
a sentence it drifted, which is how this repository came to publish three different
totals at once. Each spec left `cargo fmt`, `cargo clippy -D warnings` and `tsc`
clean at its own commit; nothing has re-run the workspace across all of them at once,
and the phase that does is the last thing before a release.

| Branch | State |
| --- | --- |
| `v1` | this branch. Everything the roadmap built is here, unpushed |
| `main` | the released line. `v0.1.0` is its tag |
| `origin/completion-driver` | **superseded.** The driver shipped on `v1` (`17c889c`, `cc4c106`, `2182819`, `3b79a02`); nothing on that branch is wanted |
| `origin/linux-ci` (#31) | open and **superseded.** Linux was removed from the road to 1.0 on 2026-08-16 |

`v0.1.0` is released. `curl` works, and every route that installs rather than builds
hands over that build rather than this one — README's status notice says so and its
route table answers it per row, and a rule in
`ui/src/design/docs-consistency.test.ts` fails if that paragraph goes before the
release that catches the routes up, and fails again if it survives it. **The Homebrew
formula route was run as a route on 2026-08-19, and it fails for the public today**:
the tap serves `Formula/tervin.rb` as `main` has it, whose first command is still
`npm ci`, and the pnpm repair sits on this branch — so landing this branch on `main`
is what makes that route deliver, and nothing else does. The same run proved the
repaired formula through Homebrew itself, from a tap pointed at this checkout;
`docs/MANUAL-TEST.md` §11 holds the transcript. **`npx tervin`
does not work** — the package is not on the registry. The README says so honestly;
keep it that way until it is true, and read the release entry under *Next steps*
before making it true.

---

## Traps in this repository

Each of these cost real time. None are obvious from reading the code.

**Do not edit Rust while `pnpm app` is running.** The Tauri watcher rebuilds and
restarts the app, killing the user's Threads mid-run. **Switching branches does
the same thing** — the watcher sees the changed files. Use a `git worktree` for
branch work while the app is up.

*Half of that trap now has a way out, and only half.* Run `tervin daemon start`
before launching and the pseudo-terminals live in a process the restart cannot
take with it: the window still goes, and the next one takes the panes back with
their shells still running. What was observed is a window killed outright and
relaunched (`tests/e2e/reattach.e2e.ts`); nobody has watched the watcher itself
do it. **Threads are not covered** — an agent Tervin launched is a child of the
window and still dies with it — so the trap stands for the case it was written
about, and the worktree advice with it.

**`gh pr merge --delete-branch` auto-closes any PR based on that branch**, and a
closed PR cannot be reopened or have its base changed. That is how #34 was lost
and became #37. Retarget dependent PRs *before* merging their base.

**This repository allows squash merges only.** However many commits a branch holds,
it lands as one, so put the narrative in the PR body — that becomes the commit
message.

**The ruleset requires up-to-date branches.** Every merge makes the next PR
`BEHIND`. `gh pr update-branch <n>`, one at a time, then re-arm `--auto`.

**Squash merges do not appear in `git branch --merged`.** Find merged branches
with `gh pr list --state merged --json headRefName`.

**Never `git push --force --all`.** It destroyed three merged PRs earlier in this
project. `--force-with-lease` on one named branch.

**zsh does not word-split unquoted variables**, and `grep --include=*.rs` needs
the pattern quoted or the glob expands first.

**An agent running inside Tervin can commit to whatever repo it is pointed at.**
Check `git log` for commits you did not write. Point test agents at
`~/tervin-testbed` (`./scripts/testbed.sh`), never at Tervin's own source.

---

## Facts already established

Do not re-derive these.

**The gate must print nothing when it does not object.** Claude Code accepts
`allow`, `deny`, `ask`. Given anything else — including Tervin's own `defer` — it
**ends the turn immediately and reports success**. Because the gate sees every
tool call, that killed every Thread at its first action. Silence plus exit 0 is
"no opinion"; a denial is a reason on stderr with exit 2. Verified by substituting
a hook that printed only the `defer` line and reproducing it exactly.

**Model aliases resolve; do not pin identifiers.** `--model sonnet` resolved to
`claude-sonnet-5` on the work account, verified. A pinned `claude-opus-4-1` rots
in the worst way — the old name still resolves, so it fails by quietly running
last year's model rather than erroring.

**`--effort` exists on the shipped 2.1.220 binary**, taking `low`, `medium`,
`high`, `xhigh`, `max`. An unrecognised value is a **warning**, not an error: the
CLI falls back to the default and runs anyway, so a wrong list produces a session
that reports one effort and spends another. Verified against the binary.

**A plan reaches the Plan surface by one of two routes, and neither is a mode you
can switch into afterwards.** `ExitPlanMode` is in a session's tool list only when
the Thread *started* in plan mode. The other route is the file the agent writes
anyway: a `Write` under the CLI's plans directory — `~/.claude/plans`, or `plans`
under `CLAUDE_CONFIG_DIR` when the profile sets one — is recognised as a plan and
shown as the markdown it holds. `Edit` is deliberately not recognised: it puts the
old and new strings on the wire and not the file, so there is one hunk to build an
event from and no plan.

**`TERM=dumb` disables zsh's ZLE**, and with no ZLE there is no completion system:
Tab inserts a literal tab and the reply is empty, which looks exactly like a shell
with no completions installed.

**`Read` on a pty blocks uninterruptibly.** A deadline checked between reads is
not a deadline. Read on a thread behind a channel and use `recv_timeout`.

**A shell's line editor calls `tcsetattr` with `TCSAFLUSH` when it starts**, which
*discards* queued input. Input written a moment too early is destroyed, not
delayed. `PtySession` gates writes until `ICANON` clears; do not remove that.

**OSC 7 carries a hostname, not nothing.** zsh sets `$HOST`, so a bare "is it
empty" test classifies every local `cd` as remote. `Some(host)` must mean
genuinely elsewhere.

**A `.app` launched from Finder cannot see Homebrew.** `launchd` gives it a
minimal `PATH`, so a released Tervin reported the user's own agents as missing
while the same binary found them from a terminal. Resolution lives in
`tervin-core` for that reason (`2011b33`), and there were three separate `which()`
implementations that had to move together.

**Homebrew 6 refuses an untrusted third-party tap, and there is no interactive
prompt.** `brew install` from the tap stops at *"Refusing to load formula … from
untrusted tap"* on a real PTY exactly as in a script; `brew trust
quintinbotes/tervin` is the consent, stored in `~/.homebrew/trust.json`. Observed
on 6.0.17 driving the real tap on 2026-08-19. Every offer of the route now carries
the trust line, a rule in `ui/src/design/docs-consistency.test.ts` fails if one
drops it, and older Homebrew — where the subcommand does not exist — never gated
the install.

---

## Two patterns worth knowing

Nearly every bug found in the last session was one of these.

**Built in Rust, unreachable from the UI.** Six in one day: `LaunchConfig.model`
emitted `--model` and was never set; `permission_mode` was plumbed and never sent,
so the Plan surface could never fill; `task_progress` was parsed nowhere while a
`subagents` capability was advertised; `SessionMetadata` had no `cwd` though the
normalizer tracked it; `set_project_root` was correct and called from nowhere; the
dialog plugin was a dependency with permission granted and never invoked. All 63
Tauri commands are now called — but check new fields, not just commands. Checking
the fields found a seventh: `ThreadInfo.diagnostics` crossed the boundary, reached
`api.ts` and was drawn nowhere, so every runtime's stderr was collected and
discarded at the same time. See `docs/INDICATION.md` §6, which lists what the same
scan found still unread and why each is acceptable.

**The app does something and does not say so.** A plan proposed with no
indication. A button that appears dead because the agent already moved on. A
message queued silently while the agent is busy. A divider that looked
unresizable because the target was 5px. Each was fixed individually; the pattern
was not. This is what the user meant by "unclear what to do where and when".

The pattern now has a list rather than a seventh instance:
[`docs/INDICATION.md`](./INDICATION.md) records every asynchronous transition in
`ui/src` — the store actions, the timers and debounces, the disabled controls, the
swallowed failures — with what indicates it and a verdict of present, fixed, or
recorded with a reason. Add a row when you add a transition; §1 is the five greps
that rebuild the list from scratch.

---

## Next steps, in order

Nobody has done any of these. Where an earlier version of this document asked for
something that has since been built, the entry is gone rather than struck through —
`CHANGELOG.md` is the record of what happened, and a list of finished work at the
top of a to-do list is how the last one stopped being read.

### 1. The release, and only then npm

**npm is no longer blocked, and that is not permission to publish.** The 403 this
document used to record is gone: the owner logged in interactively, `npm whoami`
answers, and `npm view tervin` returns 404, so the name is free (`96c388a`).
`.github/workflows/release.yml` publishes over trusted publishing with
`id-token: write` scoped to the `npm` job alone, so no long-lived token is needed.

What blocks it is **order**, not credentials. `packaging/npm/package.json` is pinned
to 0.1.0 and downloads a release artifact rather than carrying one, so publishing it
today would make `npx tervin` work mechanically while delivering the August build —
without the daemon, the completion driver, Paper Chrome, or any of the defect fixes
in `CHANGELOG.md`. A route that works and delivers something months old is worse
than the honest absence there is now, because an absence does not pretend. Finish,
test, cut a release carrying this work, point the package at that release, and only
then publish. Every one of those steps is the owner's, and **Publishing** below is
that sequence with the commands. The landing on `main` that starts it is also what
repairs the public Homebrew formula route: the tap serves `main`, and `main`'s
formula still opens with `npm ci` rather than with the pnpm repair this branch
carries — run as a route on 2026-08-19 and watched failing exactly there.

What did change in the package: `packaging/npm/manifest.json` shipped
`"sha256": "REPLACE_ME"` for both architectures, because the workflow fills it in and
a hand publish does not. It now carries the released `v0.1.0` tarball's real digest,
`packaging/npm/check-manifest.js` runs as `prepublishOnly` and refuses a publish that
would ship a placeholder, and `bin/tervin.js` refuses to install rather than warning
and downloading unverified. That is the honesty rule on the one route where a
placeholder is invisible until somebody has already installed from it.

### 2. What the build finished and named as unfinished

Each is one thing rather than a project, and each is written down where it happens
as well as here.

- **No Block has ever crossed a real SSH connection.** The remote install is driven
  against real zsh, fish and nushell prompts and a real filesystem, and no test
  opens a connection or starts a container. `docs/MANUAL-TEST.md` §2 has the box.
  `docs/COMPETITIVE-SPEC.md` §3.3.
- **The renderer comparison has one competitor of the four it names.** Ghostty,
  kitty and Alacritty are installed on the measuring machine and will not run a
  command there; each has a row saying so with its version. A machine that can drive
  them gets the missing rows from `./scripts/renderer-comparison.sh`.
  `docs/PERFORMANCE.md`, and `docs/COMPETITIVE-SPEC.md` §3.7.
- **CI has never run the e2e lane, and that is still true.** The `desktop-e2e` job
  exists in `.github/workflows/ci.yml` and carries a comment saying nobody has read a
  run of it. A green lane that executed no scenario is worse than no lane, and only a
  push answers whether a GitHub runner gives this process a session in which a window
  can be created and painted — the job's own comment says what to do with either answer.
  *What is now known is the half that can be known locally: on 2026-08-24 the whole
  suite ran green on this machine — 12 spec files, **49 scenarios**, against a real
  build. So a red first run in CI is about the runner rather than about the suite.*
- **The daemon's seven-day cap has never been reached.** `ending_now` in
  `crates/tervin-app/src/daemon.rs` is the supervision loop's decision lifted out of
  the loop so it can be asserted either side of the bound; no daemon has run that
  long. `docs/COMPETITIVE-SPEC.md` §3.8.
- **`.tervin/commands.toml` and `.tervin/layouts/*.json` are listed and adopted by
  nothing.** Both say so on their own row rather than leaving it to be found.
  `docs/COMPETITIVE-SPEC.md` §4.4.
- **Review shows one working tree at a time and links no Block.** Attribution is
  file-level, which is said wherever it is drawn.
  `docs/COMPETITIVE-SPEC.md` §4.1.
- **#10 — Block output past its `133;D`.** The case the issue names is now asserted
  by `excludes_marker_bytes_and_prompt_from_output` in
  `crates/block-engine/src/builder.rs`. Whether the issue is stale or names a path
  that test does not cover is one careful read of both, and nobody has done it.
- **#17 — `a_closed_port_reads_as_refused_rather_than_as_a_timeout`** failed once
  under full-workspace load and passes in isolation. An intermittently red suite
  trains people to re-run rather than read.

### 3. Parked, and the user's call to unpark

- **#16, the UX pass.** The user's verdict was that the interface "does not behave
  well at all", and they chose to finish the roadmap first. Parts of it have since
  been answered by name — the busy-agent indication (`2011b33`), the five zones and
  the inspector (`a801795`), the Paper Chrome pass (`c918c11`) — and nobody has read
  the issue back against what shipped. Do not close it and do not start a fresh pass
  without asking.
- **#31, Linux CI.** Superseded rather than waiting: Linux left the road to 1.0 on
  2026-08-16. Its specification is kept whole, because deferring work does not change
  what it describes.

### 4. Needing a person, not a change

The GitHub repository description and topics are still empty. Wording was drafted
once and left for the owner, because it is public-facing.

---

## Publishing

The npm route is the only one whose last step is an action on the owner's account
rather than a commit, so it is written down here instead of performed. **Nothing in
this repository runs any of it**, and `docs/v1/specs/25-install-routes.md` says why:
publishing before a release exists makes `npx tervin` work mechanically while handing
the caller the August build.

Steps 1 and 2 are judgement. Steps 3 and 4 are commands, and step 4 is the owner's.

The order is no longer only written here. `packaging/npm/manifest.json` used to carry
`"sha256": "REPLACE_ME"`, and a publish out of order was refused by that placeholder
rather than by any decision — filling in the real digest, which had to happen, took the
obstacle away with it. So `check-manifest.js` now reads `CHANGELOG.md` as well as the two
files beside it and refuses while this tree still files work no release carries. Step 1
is what clears it, which is why step 1 is first.

**1. Cut the release that carries this work.** `packaging/release.sh` builds, tests
and prints every checksum; tagging is what makes `.github/workflows/release.yml`
upload the assets and `SHA256SUMS.txt` beside them. The npm job in that workflow is
`needs: build` for this reason — a package pointing at assets that do not exist yet
is a broken `npx` for however long the gap lasts.

That run is also what retires README's paragraph about what an install route
delivers. Once the workflow has rewritten `Casks/tervin.rb`, the version there is
the one the tree is building and `CHANGELOG.md` files that work under the release
that shipped it, at which point `ui/src/design/docs-consistency.test.ts` stops asking
for the paragraph and starts failing on it. Delete it, and move the route table's
`Delivers` column to the new version — that column is not an expiring claim and
stays.

**2. Point `packaging/npm/` at that release.** Both files, and seven readings
between them: `package.json`'s `version`, and in `manifest.json` the `version`, the tag inside
`baseUrl`, each architecture's `file`, and each architecture's `sha256`. The digest is
published beside the artefact, so read it rather than typing it:

```sh
V=0.2.0   # the tag that was just released
curl -fsSL "https://github.com/QuintinBotes/tervin/releases/download/v${V}/SHA256SUMS.txt"
```

Both architectures take the same universal tarball, so both `sha256` fields carry the
`Tervin-${V}-macos-universal.tar.gz` line from that file. `pnpm exec vitest run
ui/src/design/docs-consistency.test.ts` fails if any of those readings disagrees with
`Cargo.toml` and `crates/tervin-app/tauri.conf.json`.

**3. Rehearse the publish.** One command, and the bare spelling is the rehearsal —
`--dry-run` asks for the same thing by name:

```sh
packaging/publish-npm.sh
```

It runs every check in order and sends nothing. `check-manifest.js` goes first — before
step 1 it refuses, naming the heading in `CHANGELOG.md` that says why, and that refusal
is the check rather than an obstacle to work around — then the four version-bearing
files are read live (`Cargo.toml`, `crates/tervin-app/tauri.conf.json`, and the two in
`packaging/npm/`), then every digest in `manifest.json` is compared against the
release's own `SHA256SUMS.txt`, fetched from the URL the manifest itself names — step
2's "read it rather than typing it" as a refusal instead of a sentence — then
`npm whoami` must answer, and finally `npm publish --dry-run` runs with the packed list
held to exactly `README.md`, `bin/tervin.js`, `manifest.json`, `package.json`.
`check-manifest.js` is a publish-time guard and belongs outside the package; if it shows
up in that list, `files` or `.npmignore` moved. Each of those refusals is driven on
scratch trees by `ui/src/design/docs-consistency.test.ts`, so the guard is tested rather
than trusted.

**4. Publish, and then make this step never be a hand one again.** The same command
with the one flag that acts outward, and it is the owner's:

```sh
packaging/publish-npm.sh --for-real
```

It reruns the whole of step 3 first — the real publish is always behind a passing
rehearsal — and ends with `npm publish --access public` from `packaging/npm`. Replace
step 3's spelling rather than appending to it: `--dry-run --for-real` in either order
exits 2 and sends nothing, because a line recalled from history with a flag added still
reads as the rehearsal it was.

Then on npmjs.com, in the `tervin` package settings, add a GitHub Actions trusted
publisher with repository `QuintinBotes/tervin` and workflow file `release.yml`, and
retire the fallback secret:

```sh
gh secret delete NPM_TOKEN --repo QuintinBotes/tervin
```

The order is forced rather than preferred: npm will not accept a trusted publisher for
a package that does not exist, so the first publish has to be a hand one and every
publish after it comes from the workflow, which already requests `id-token: write` for
the `npm` job alone.

Afterwards, `npx tervin` on a machine that has never run Tervin is the only evidence
the route delivered anything — `docs/MANUAL-TEST.md` §11 has the box, and it asks for
the version that starts rather than for an exit code.

---

## How to test

```sh
./scripts/testbed.sh    # ~/tervin-testbed: a real bug, a dirty tree, an AGENTS.md
pnpm app
```

`docs/MANUAL-TEST.md` is ordered so an early failure tells you not to trust what
follows. Start a **fresh Thread after any rebuild** — one launched by the previous
binary holds a socket that no longer answers and will keep failing regardless of
what was fixed.
