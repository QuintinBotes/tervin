# Handoff

Written for whoever picks this up next. It assumes you have read `README.md` and
`docs/COMPETITIVE-SPEC.md` and skips anything they already say.

Two things this document is for: telling you what is true right now, and stopping
you rediscovering things that cost hours. Where something was verified against a
real binary or a real run, it says so. Treat anything not marked as verified as a
claim you should check.

---

## Where the repository is

`main` is green: **705 Rust tests, 342 vitest**, clippy and fmt clean. Everything
from the last session is merged (#33, #35, #36, #37, #38).

| Branch | State |
| --- | --- |
| `main` | current, green |
| `completion-driver` | §3.2 in progress, pushed, **no PR, called from nowhere** |
| `linux-ci` (#31) | open, parked. Linux is deferred; macOS is the focus |

`v0.1.0` is released. `curl` and Homebrew work. **`npx tervin` does not** — the
package is not on the registry. The README says so honestly; keep it that way
until it is true.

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

**npm:** the token authenticates as `quintinbotes` and is then refused with 403 —
the account requires 2FA for writes. npm is **deprecating** tokens that bypass
2FA, so the token route is closing. Publish v0.1.0 by hand from a real terminal
(`npm login` needs a TTY), then configure trusted publishing for
`QuintinBotes/tervin/release.yml` and delete `NPM_TOKEN`.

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

### 1. Say once that a shell cannot be driven — §3.2's other half

**The completion itself has landed.** `shell-integration`'s `completion` module drives
the user's own zsh on a pty and asks fish and bash as subprocesses, a cache in
`tervin-app` makes a repeated prefix free, and ⌘E draws what comes back;
`docs/v1/specs/03-completion.md` marks seven of its eight slices done, with the numbers
each was measured at.

What is left is the sentence: *a shell Tervin cannot drive degrades silently to today's
behaviour **and says so once in the Bridge panel***. It does not say so. `shell_complete`
already returns `completion_unsupported` apart from `completion_timeout` precisely so
that notice could tell a permanent fact from one slow reply — nothing in `ui/src` reads
either code, and `UndrivableShell::notice()`, the sentence such a notice would carry, has
no caller outside its own test. Until it lands, half of §3.2's exit criterion is unmet:
the completions are sourced from the shell, and the saying-so is not there.

The findings below were established against real zsh 5.9 on a real pty and are why the
driver is shaped as it is. They are kept because each of them fails *silently* and looks
exactly like "this shell has no completions installed".
`docs/v1/specs/03-completion.md` has a line you can paste into `zsh -f -i` to watch it.

**The widget was never the problem.** After that setup, `bindkey '^T'` answers
`"^T" _tervin_done` and `which _tervin_done` prints the body back intact. Quoting
a function body through one written line works. Do not spend an hour there; the
previous version of this paragraph said to, and it was wrong.

**The marker arrives in the wrong place, not never.** ZLE flushes its completion
display when the widget *returns*, so a `print -n` inside the widget lands before
the candidates: the stream reads `<echo of the line><DONE>\r\n<candidates>`. A
read loop that stops at `DONE` captures the echo and none of the listing. The
empty result that looked like "no marker ever arrives" was a terminator in the
wrong position.

**Terminate with a second keystroke, not a second print.** The shape is still
right — a *distinguishable second event*, not a count of the first — but it has to
be a second key. Bind `^T` to a widget that only runs `zle expand-or-complete`,
bind `^G` to one that only runs `print -n <END>`, and send the line, `^T`, `^G`.
ZLE reads the second key after it has flushed the listing, so `END` is last.
Verified at pty widths 1, 100, 110 and 200 for `git commit -`, `git ` and
`git checkout `, and still last when `^G` is written 50 ms later, while compsys is
still working.

**`zstyle ':completion:*' list-prompt ''` must come out of the recipe.** Setting it
is what *enables* zsh's scrolling pager. With it set, a 24-row pty stops after 23
of git's 141 subcommands and ends `At Top: Hit TAB for more, or the character to
insert`; without it the same shell lists all 141. `LISTMAX` large is the one that
suppresses `do you wish to see all 141 possibilities (560 lines)?`. They are not a
pair, and the old recipe had them the wrong way round.

**The child's directory decides the answer.** `zsh -f -i` inherits the caller's
cwd, and `git checkout ` outside a repository offers nothing at all — echo,
marker, no candidates, which reads exactly like a shell that cannot be driven. The
driver has to be told which directory to ask about.

**Width trades descriptions against whole values, and `COLUMNS=1` is the lossy
side.** At width 1, `git commit -` gives 56 bare values one per line and no
descriptions; at width 110 the same query gives 38 rows of
`--all  -a  -- stage all modified and deleted paths`. Worse, width 1 *truncates the
value* whenever the group carries descriptions: `git ` comes back as 141 rows cut
to three characters — `add am app arc arc … mer mer mer mer`, 87 distinct out of
141. §3.2's own exit criterion is "`git ` offers subcommands", so `COLUMNS=1`
cannot be the recipe. Take a real width and unpack the columns: at width 110
`git checkout ` packed twelve entries — `HEAD` and eleven branches — onto one row.

**Budget about half a second.** Measured here, keystroke to listing:
`git commit -` 180–430 ms, `git checkout ` 366–510 ms, the top of each range being
a cold shell paying for compsys autoload. `git checkout ` shells out to git, so a
budget tuned on the fast case reports "this shell has no completions" for the slow
one.

`TERVIN_COMP_DEBUG=1` dumps the raw and decoded streams. Every failure in this
module is silent and looks identical to "this shell has no completions", so use it.

### 2. Say when the agent is busy (task #15)

The highest-value item from the user's UX complaints. Sending a turn while the
agent is mid-turn queues it with no acknowledgement — no busy state, no "queued",
nothing changes. The user reported this as "the agent is useless in responding".
Same root as the Plan surface's Approve button appearing to do nothing.

### 3. ~~Surface unmodelled runtime messages~~ (task #18) — **done**

`runtime.unclassified` was filtered out of the timeline entirely, so anything the
normalizer did not model was invisible rather than plain. That is exactly how
subagent `task_progress` hid — the data was never missing, it was in the discard
bucket.

The filter in `ThreadPanel` is gone, so an unmodelled event is a timeline row
carrying the adapter's own summary. The count lives in **Settings → Agents**, not
in a Bridge panel: there is no Bridge panel yet, and `21-new-surfaces.md` 21.8
builds one. That slice should *move* the `UnclassifiedRuntimes` field rather than
add a second count — the fact it needs is `agents_unclassified`.

Counted in SQL (`Store::unclassified_counts`) rather than over the Threads a
session has loaded, so the number does not shrink because the app restarted. Only
runtimes that have produced one get a row; "0 unclassified" for every installed
runtime would be a capability claimed from configuration. The stored body behind
the newest one is readable through `event_raw_payload`, which is what finally
gives `Store::raw_payload` a caller in production.

### 4. Smaller, well-understood

- **#10** Block output captures the next prompt's bytes past its `133;D`. Escapes
  are stripped for display now, so it is invisible rather than absent.
- **#8** ~~bash never emits `PromptEnd` (`133;B`) in the injected login shell~~
  **Fixed, and the diagnosis was wrong.** `PS1` was never the cause. bash reads
  neither `--init-file` nor `--rcfile` when it is a login shell, and every pane
  was launched with `-l`, so the injected wrapper never ran: no `133;A`, no
  `133;B`, no `133;C`, no `133;D`, no command text, no exit status and no cwd —
  a bash pane had no shell integration at all, and the Connections panel showed
  it as fully hooked. `Injection::apply_args` now takes the flag off the launch
  and points bash at a wrapper that reproduces login startup (`/etc/profile`,
  then the first of `.bash_profile`, `.bash_login`, `.profile`). What it cannot
  reproduce: `shopt -q login_shell` answers false, `$0` is not `-bash`, and
  `~/.bash_logout` does not run on exit. Observed in
  `shell-integration`'s `a_login_bash_pane_reports_all_four_prompt_marks_and_a_whole_command`.
- **#17** `session-manager`'s `a_closed_port_reads_as_refused_rather_than_as_a_timeout`
  failed once under full-workspace load and passes in isolation. An
  intermittently red suite trains people to re-run rather than read.

### 5. Parked, and the user's call to unpark

- **#16** the UX pass. The user's verdict was that the interface "does not behave
  well at all". They chose to finish the roadmap first. Do not start this without
  asking.
- **#31** Linux CI. It found three real defects before being parked, two of them
  unsound tests that had never tested what they claimed.

### 6. Last: npm (task #5)

Blocked on the user's account, not on code. See the facts above.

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
