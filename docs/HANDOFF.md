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
ran 21st. All but two have run. The two that have not are
`docs/v1/specs/13-security-sweep.md` (25th) and `docs/v1/specs/25-install-routes.md`
(26th), which is why `docs/v1/` is still in the repository: it is the input to the
work that remains, and deleting the roadmap would delete the specification of the
next two things to do. `docs/v1/RESUME.md` is the mid-run note the harness kept, and
it is still how the runner is driven.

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

`v0.1.0` is released. `curl` and Homebrew work. **`npx tervin` does not** — the
package is not on the registry. The README says so honestly; keep it that way until
it is true, and read the release entry under *Next steps* before making it true.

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

**This repository allows squash merges only.** A branch of sixteen commits lands
as one, so put the narrative in the PR body — that becomes the commit message.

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

**A plan only exists if the Thread started in plan mode.** `plan.proposed` comes
from `ExitPlanMode`, which an agent calls only when planning was its starting
mode. Switching mode afterwards produces nothing.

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

### 1. The final security re-sweep — `docs/v1/specs/13-security-sweep.md`

25th in `ORDER.json` and not run. It exists because the roadmap opened three
surfaces the first hardening pass never saw, and each is safe as designed and
unsafe as extended: **triggers** are an unattended actor that can run a command and
start a Thread with output attached; the **daemon** is a long-lived process holding
every PTY behind a Unix socket that carries every keystroke and every byte of
output; **`.tervin/`** is a directory read out of a cloned repository. Auditing the
three together, after they exist, is the point — auditing each at design time
already happened and is not the same check.

### 2. Every install route in the README actually works — `docs/v1/specs/25-install-routes.md`

26th, and the last. `docs/MANUAL-TEST.md` §11 already carries the rule it enforces:
install from a real artifact on a machine that has never run Tervin, and *every
install route in the README works or is not in the README*.

### 3. The release, and only then npm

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
then publish. Every one of those steps is the owner's.

### 4. What the build finished and named as unfinished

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
- **CI has never run the e2e lane.** The `desktop-e2e` job exists in
  `.github/workflows/ci.yml` and carries a comment saying nobody has read a run of
  it. A green lane that executed no scenario is worse than no lane.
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

### 5. Parked, and the user's call to unpark

- **#16, the UX pass.** The user's verdict was that the interface "does not behave
  well at all", and they chose to finish the roadmap first. Parts of it have since
  been answered by name — the busy-agent indication (`2011b33`), the five zones and
  the inspector (`a801795`), the Paper Chrome pass (`c918c11`) — and nobody has read
  the issue back against what shipped. Do not close it and do not start a fresh pass
  without asking.
- **#31, Linux CI.** Superseded rather than waiting: Linux left the road to 1.0 on
  2026-08-16. Its specification is kept whole, because deferring work does not change
  what it describes.

### 6. Needing a person, not a change

The GitHub repository description and topics are still empty. Wording was drafted
once and left for the owner, because it is public-facing.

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
